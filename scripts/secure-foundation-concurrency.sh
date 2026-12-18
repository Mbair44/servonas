#!/usr/bin/env bash
set -euo pipefail
# Caller supplies the disposable local PG connection only.
[[ "${PGHOST:-}" == "127.0.0.1" && "${PGPORT:-}" == "54322" ]] || { echo 'Local disposable database required' >&2; exit 1; }
sql=(psql -X -v ON_ERROR_STOP=1 -q)
"${sql[@]}" -c "begin; select secure_test.provision('e','secure-test-race'); select pg_sleep(0.3); commit" >/dev/null &
a=$!
"${sql[@]}" -c "begin; select secure_test.provision('e','secure-test-race'); commit" >/dev/null &
b=$!
wait "$a"; wait "$b"
"${sql[@]}" -c "select secure_test.ok((select count(*)=1 from public.businesses where slug='secure-test-race'),'concurrent provision'); select secure_test.ok((select count(*)=1 from public.website_builder_drafts where token_hash=repeat('e',64)),'concurrent draft');"
"${sql[@]}" -c "begin; select * from public.claim_website_builder_draft(repeat('e',64),'a0000000-0000-4000-8000-000000000001'); select pg_sleep(0.3); commit" >/dev/null &
a=$!
"${sql[@]}" -c "select secure_test.denied(\$q\$select * from public.claim_website_builder_draft(repeat('e',64),'a0000000-0000-4000-8000-000000000002')\$q\$,'concurrent other user');" >/dev/null &
b=$!
wait "$a"; wait "$b"
"${sql[@]}" -c "select secure_test.ok((select count(*)=1 from public.business_members m join public.businesses b on b.id=m.business_id where b.slug='secure-test-race' and m.role='owner' and m.user_id=b.owner_user_id),'concurrent owner'); select count(*) as executed_assertions from secure_test.assertions;"
