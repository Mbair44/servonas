"""Generate disposable ACL-only legacy objects absent from historical reconstruction.
Fail-closed functions are never used to test business logic.
"""
from pathlib import Path
import re
import sys

root = Path(sys.argv[1])
files = [*root.glob("20261227042107_*.sql"), *root.glob("20261227042320_*.sql")]
sql = """-- Synthetic legacy view for permission DDL only.
create view public.booking_details as select id,business_id from public.bookings;
grant select on public.booking_details to public,anon,authenticated;
"""
signatures = []
for file in files:
    for signature in re.findall(r"revoke all on function (public\.\w+\([^;]*?\)) from public", file.read_text(), re.I):
        if signature not in signatures:
            signatures.append(signature)
defined = {"resolve_canonical_customer_id", "customer_merge_feature_enabled", "timeline_actor_name"}
for signature in signatures:
    if signature.split("(")[0].split(".")[-1] in defined:
        continue
    name, args = signature.split("(", 1)
    args = args[:-1]
    ddl = f"create function {name}({args}) returns void language plpgsql as $stub$ begin raise exception 'Disposable ACL fixture only'; end $stub$"
    sql += f"do $fixture$ begin if to_regprocedure('{signature}') is null then execute $ddl$" + ddl + "$ddl$; end if; end $fixture$;\n"
print(sql)
