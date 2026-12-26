"""Exercise the coordinated synthetic fixture over a loopback PostgREST instance.

Run only against the disposable schema seeded by jira127-postgrest-coordinated.sql.
The server must use the local synthetic JWT secret below.
"""
import base64
import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

port = int(sys.argv[1])
if not 1024 <= port <= 65535:
    raise ValueError("A loopback test port is required")
base = f"http://127.0.0.1:{port}/"
secret = b"servonas-local-synthetic-jwt-secret-00000000"
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ident(name):
    return str(uuid.UUID(hashlib.md5(("jira127-full-collection:" + name).encode()).hexdigest()))


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=")


def token(name):
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    claims = encode(json.dumps({"role": "authenticated", "sub": ident(name), "exp": int(time.time()) + 600}).encode())
    message = header + b"." + claims
    return (message + b"." + encode(hmac.new(secret, message, hashlib.sha256).digest())).decode()


tokens = {name: token(name) for name in ("actor", "manager", "collector", "outsider")}


def request(path, who, body=None):
    headers = {"Authorization": "Bearer " + tokens[who], "Content-Type": "application/json"}
    req = urllib.request.Request(base + path, headers=headers, data=None if body is None else json.dumps(body).encode())
    try:
        with opener.open(req, timeout=15) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode()


def check(path, who, status, body=None, expected=None):
    actual, data = request(path, who, body)
    assert actual == status, (path, who, actual, data)
    if expected is not None:
        assert data == expected, (path, who, data, expected)
    return data


business = ident("business")
booking = ident("booking")
job = ident("job")
# Supplied by the disposable fixture runner using a local SQL lookup.
employee = str(uuid.UUID(os.environ["JIRA127_TEST_MANAGER_EMPLOYEE_ID"]))
collector_employee = str(uuid.UUID(os.environ["JIRA127_TEST_COLLECTOR_EMPLOYEE_ID"]))
view = "jira127_financial_bookings?select=total_cents,balance_due_cents&business_id=eq." + business
expected = [{"total_cents": 10776, "balance_due_cents": 8691}]
check(view, "actor", 200, expected=expected)
check(view, "manager", 200, expected=[])
check(view, "collector", 200, expected=[])
check(view, "outsider", 200, expected=[])
other_view = "jira127_financial_bookings?select=total_cents&business_id=eq." + ident("other-business")
check(other_view, "outsider", 200, expected=[{"total_cents": 25000}])
check(other_view, "actor", 200, expected=[])
check("bookings?select=total_cents&id=eq." + booking, "collector", 403)
check("bookings?select=stripe_customer_id&id=eq." + booking, "actor", 403)
check("booking_manage_tokens?select=token_hash", "collector", 403)
check("employee_financial_permissions?select=*", "collector", 403)
check("rpc/set_employee_financial_permission", "manager", 403,
      {"p_business_id": business, "p_employee_id": employee, "p_enabled": True})
grant = {"p_business_id": business, "p_employee_id": employee, "p_enabled": True}
check("rpc/set_employee_financial_permission", "actor", 200, grant, True)
check(view, "manager", 200, expected=expected)
auth = check("rpc/financial_authorization", "manager", 200, {"p_business_id": business})
assert auth["ordinary"] and not any(auth[k] for k in ("stripe", "subscription", "refund", "permission_admin")), auth
grant["p_enabled"] = False
check("rpc/set_employee_financial_permission", "actor", 200, grant, False)
check(view, "manager", 200, expected=[])  # Same JWT after revocation.
collect = {"p_job_id": job, "p_amount": 4000, "p_method": "cash",
           "p_received_at": "2030-01-01T12:00:00Z", "p_reference": "synthetic", "p_key": "http-synthetic-collection"}
payment = check("rpc/technician_record_job_payment", "collector", 200, collect)
replay = check("rpc/technician_record_job_payment", "collector", 200, collect)
assert payment == replay, (payment, replay)
check(view, "actor", 200, expected=[{"total_cents": 10776, "balance_due_cents": 4691}])
over = dict(collect, p_amount=4692, p_key="http-synthetic-overcollection")
check("rpc/technician_record_job_payment", "collector", 400, over)
check("rpc/set_employee_collection_permission", "collector", 403,
      {"p_business_id": business, "p_employee_id": employee, "p_enabled": True})
collection_grant = {"p_business_id": business, "p_employee_id": collector_employee, "p_enabled": False}
check("rpc/set_employee_collection_permission", "actor", 200, collection_grant, False)
check("rpc/technician_record_job_payment", "collector", 403, collect)  # Same JWT after revocation.
collection_grant["p_enabled"] = True
check("rpc/set_employee_collection_permission", "actor", 200, collection_grant, True)
full = dict(collect, p_amount=4691, p_method="check", p_key="http-synthetic-final")
final_payment = check("rpc/technician_record_job_payment", "collector", 200, full)
assert str(uuid.UUID(final_payment)) == final_payment
check(view, "actor", 200, expected=[{"total_cents": 10776, "balance_due_cents": 0}])
print("PASS coordinated PostgREST redaction, grants/revocation, isolation, collection replay and balance")
