"""Exercise a disposable local PostgREST instance using synthetic JWTs."""
import base64
import hashlib
import hmac
import json
import sys
import time
import urllib.error
import urllib.request

base = "http://127.0.0.1:" + sys.argv[1]
secret = b"jira127-local-synthetic-jwt-secret-00000000"
business = "00000000-0000-0000-0000-000000000001"
other = "00000000-0000-0000-0000-000000000002"
employee = "00000000-0000-0000-0000-000000000021"

def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=")

def token(number):
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    claims = encode(json.dumps({"role":"authenticated","sub":f"00000000-0000-0000-0000-{number:012d}","exp":int(time.time())+300}).encode())
    message = header + b"." + claims
    return (message + b"." + encode(hmac.new(secret, message, hashlib.sha256).digest())).decode()

def request(path, number, body=None):
    headers = {"Authorization":"Bearer " + token(number), "Content-Type":"application/json"}
    req = urllib.request.Request(base + "/" + path, headers=headers,
        data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode()

for attempt in range(60):
    try:
        if request("bookings?select=id", 11)[0] == 200:
            break
    except OSError:
        pass
    time.sleep(0.5)
else:
    raise RuntimeError("PostgREST did not become ready")

def expect(path, number, status, value=None, body=None):
    actual, data = request(path, number, body)
    assert actual == status, (path, number, actual, data)
    if value is not None:
        assert data == value, (path, number, data)

expect("booking_amendment_fulfillment_revisions?select=fulfillment_snapshot", 13, 200, [])
projection = "rpc/jira127_operational_fulfillment?p_business_id="+business+"&p_booking_id=00000000-0000-0000-0000-000000000031"
expect(projection, 13, 200, [{"status":"applied","created_at":request(projection, 13)[1][0]["created_at"],
    "fulfillment_snapshot":{"equipment":[{"inventoryItemId":"slide","quantity":2}]}}])
expect("rpc/jira127_operational_fulfillment?p_business_id="+other+"&p_booking_id=00000000-0000-0000-0000-000000000031", 13, 200, [])
view = "jira127_financial_bookings?select=total_cents"
expect(view, 13, 200, [])
expect("booking_manage_tokens?select=token_hash", 13, 403)
expect("booking_manage_tokens?select=token_hash", 11, 403)
expect("bookings?select=total_cents", 13, 403)
expect("bookings?select=id,booking_items(unit_price_cents)", 13, 403)
expect("inventory_items?select=purchase_cost_cents", 13, 403)
expect("bookings?select=stripe_customer_id", 11, 403)
expect("rpc/financial_collected_payment_details?p_business_id="+business, 13, 200)
expect("rpc/financial_collected_payments?p_business_id="+business, 13, 200)
status, collected = request("rpc/financial_collected_payments?p_business_id="+business, 11)
assert status == 200 and collected == 12500, (status, collected)
status, denied = request("rpc/financial_collected_payments?p_business_id="+business, 13)
assert status == 200 and denied is None, (status, denied)
expect(view, 11, 200, [{"total_cents":12500}])
expect(view, 12, 200, [{"total_cents":12500}])
grant = {"p_business_id":business,"p_employee_id":employee,"p_enabled":True}
expect("rpc/set_employee_financial_permission", 13, 403, body=grant)
expect("rpc/set_employee_financial_permission", 11, 200, True, grant)
expect(view, 13, 200, [{"total_cents":12500}])
status, collected = request("rpc/financial_collected_payments?p_business_id="+business, 13)
assert status == 200 and collected == 12500, (status, collected)
expect(view+"&business_id=eq."+other, 13, 200, [])
status, auth = request("rpc/financial_authorization?p_business_id="+business, 13)
assert status == 200 and auth["ordinary"] and not any(auth[k] for k in ("stripe","subscription","refund","permission_admin")), auth
grant["p_enabled"] = False
expect("rpc/set_employee_financial_permission", 12, 200, False, grant)
expect(view, 13, 200, [])
print("PASS PostgREST nonzero exposure, nested queries, grants, revocation and tenant isolation")
