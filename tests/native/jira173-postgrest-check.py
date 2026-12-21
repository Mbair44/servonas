import json,sys,time,urllib.parse,urllib.request
port=sys.argv[1]
business="cb25acc0-3623-4c06-9041-89a88f4ad6ed"
def query(tenant):
 params={"select":"id,open_hold:rental_return_holds!rental_return_holds_booking_id_fkey!inner(booking_id),returned:rental_return_receipts!rental_return_receipts_booking_id_fkey(booking_id)",
         "business_id":"eq."+tenant,"open_hold.business_id":"eq."+tenant,"returned.business_id":"eq."+tenant,
         "returned.outcome":"eq.returned","returned":"is.null","order":"id.asc","limit":"26"}
 with urllib.request.urlopen("http://127.0.0.1:"+port+"/bookings?"+urllib.parse.urlencode(params),timeout=2) as response:
  return json.load(response)
for i in range(50):
 try:
  result=query(business);break
 except OSError:time.sleep(.1)
else:raise RuntimeError("PostgREST did not start")
assert [r["id"] for r in result]==["00000000-0000-4000-8000-000000000011"],result
assert query("00000000-0000-4000-8000-000000000099")==[]
print("PostgREST custody and tenant filters passed.")
