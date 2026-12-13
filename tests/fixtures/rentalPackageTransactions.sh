# Sourced by the disposable PostgreSQL harness after the real package migrations.
actor='71000000-0000-4000-8000-000000000001'
component='30000000-0000-0000-0000-000000000001'
foreign_component='20000000-0000-0000-0000-000000000001'
sql -qc "insert into auth.users values('$actor'); alter role service_role bypassrls; grant select,update on inventory_items to service_role"

request(){
 local operation="$1" id="$2" key="$3" input="$4"
 printf "set role service_role; select mutate_rental_package('%s','%s',%s,'%s','71000000-0000-4000-8000-%012d','%s');" "$tenant" "$actor" "$id" "$operation" "$key" "$input"
}
details(){
 printf '{"name":"Package","slug":"%s","weekday":2300,"weekend":2300,"allowPromotions":false,"groups":[{"name":"Equipment","selectionMode":"fixed","minSelections":1,"maxSelections":1,"items":[{"inventoryItemId":"%s","quantity":%s,"upgradePriceCents":0}]}],"addons":[]}' "$1" "$2" "$3"
}
reject(){
 local output
 if output="$(q "$1" 2>&1)" || [[ "$output" != *"$2"* ]]; then
  printf 'Expected failure %s, received %s\n' "$2" "$output" >&2
  exit 1
 fi
}
state(){
 q "select b.status||':'||coalesce(string_agg(i.quantity::text,',' order by i.id),'') from rental_bundles b left join rental_bundle_groups g on g.bundle_id=b.id left join rental_bundle_group_items i on i.group_id=g.id where b.id='$package' group by b.id"
}
create_request="$(request save null 1 "$(details transaction-package "$component" 2)")"
created="$(q "$create_request")"
eq "$(q "$create_request")" "$created" 'replayed create returns its committed response'
package="$(q "select id from rental_bundles where slug='transaction-package'")"
eq "$(state)" 'draft:2' 'complete create'
reject "$(request save null 1 "$(details different "$component" 2)")" 'already used'
reject "$(request save null 2 "$(details foreign "$foreign_component" 2)")" 'active components from this workspace'
reject "$(request save null 3 "$(details invalid "$component" 0)")" 'quantities must be'
reject "${create_request/service_role/authenticated}" 'permission denied'
reject "${create_request/service_role/anon}" 'permission denied'
eq "$(q "select has_table_privilege('authenticated','rental_bundle_group_items','INSERT')")" f 'authenticated users cannot bypass the package transaction'
reject "$(request duplicate "'$package'" 4 '{}' | sed "s/$tenant/00000000-0000-0000-0000-000000000002/")" 'Package not found'

sql -qc "update rental_bundles set image_url='https://example.test/shared.webp',customer_visible=true where id='$package'"
duplicate_request="$(request duplicate "'$package'" 5 '{}')"
duplicated="$(q "$duplicate_request")"
eq "$(q "$duplicate_request")" "$duplicated" 'replayed duplicate'
eq "$(q "select status||':'||customer_visible||':'||checkout_upsell_eligible||':'||image_url from rental_bundles where slug like 'transaction-package-copy-%'")" 'draft:false:false:https://example.test/shared.webp' 'private duplicate shares image'
eq "$(q "select i.quantity from rental_bundles b join rental_bundle_groups g on g.bundle_id=b.id join rental_bundle_group_items i on i.group_id=g.id where b.slug like 'transaction-package-copy-%'")" 2 'duplicate copies components'
concurrent_copy="$(request duplicate "'$package'" 18 '{}')"
q "$concurrent_copy" >"$root/package-replay-a.log" &
first_copy=$!
q "$concurrent_copy" >"$root/package-replay-b.log" &
second_copy=$!
wait "$first_copy"
wait "$second_copy"
eq "$(sed -n '$p' "$root/package-replay-a.log")" "$(sed -n '$p' "$root/package-replay-b.log")" 'concurrent duplicate requests return the same package'
eq "$(q "select count(*) from rental_bundles where slug like 'transaction-package-copy-%'")" 2 'each duplicate request key creates exactly one copy'

# The trigger fails at the final receipt write, after parent and children changed.
sql -qc "create function fixture_fail_package_receipt() returns trigger language plpgsql as \$\$begin if new.request_id::text like '%000000000099' then raise exception 'injected late failure'; end if; return new; end\$\$; create trigger fixture_fail_package_receipt before insert on rental_package_mutation_receipts for each row execute function fixture_fail_package_receipt()"
before="$(q "select count(*) from rental_bundles")"
reject "$(request save null 99 "$(details failed-create "$component" 3)")" 'injected late failure'
reject "$(request save "'$package'" 99 "$(details changed "$component" 3)")" 'injected late failure'
reject "$(request duplicate "'$package'" 99 '{}')" 'injected late failure'
eq "$(q "select count(*) from rental_bundles")" "$before" 'failed create and duplicate rolled back'
eq "$(q "select slug from rental_bundles where id='$package'")" 'transaction-package' 'failed edit restored parent'
eq "$(state)" 'draft:2' 'failed edit restored components'
sql -qc "create function fixture_fail_package_child() returns trigger language plpgsql as \$\$begin raise exception 'injected component failure'; end\$\$; create trigger fixture_fail_package_child before insert on rental_bundle_group_items for each row execute function fixture_fail_package_child()"
reject "$(request save null 90 "$(details child-failed-create "$component" 3)")" 'injected component failure'
reject "$(request save "'$package'" 91 "$(details child-failed-edit "$component" 3)")" 'injected component failure'
reject "$(request duplicate "'$package'" 92 '{}')" 'injected component failure'
sql -qc 'drop trigger fixture_fail_package_child on rental_bundle_group_items'
eq "$(q "select count(*) from rental_bundles")" "$before" 'failed child inserts did not persist parents'
eq "$(state)" 'draft:2' 'failed replacement did not delete previous configuration'

sql -qc "insert into booking_bundle_selections(business_id,booking_id,bundle_id,bundle_snapshot,selection_snapshot,weekday_price_cents,rental_subtotal_cents) select '$tenant',id,'$package','{\"name\":\"Historical\"}','{\"quantity\":2}',2300,2300 from bookings where business_id='$tenant' limit 1"
snapshot="$(q "select to_jsonb(s) from booking_bundle_selections s where bundle_id='$package'")"
sql -qc "update inventory_items set active=false where id='$component'"
reject "$(request status "'$package'" 6 '{"status":"published"}')" 'active components from this workspace'
sql -qc "update inventory_items set active=true where id='$component'"

revision="$(q "select updated_at from rental_bundles where id='$package'")"
edit_payload="$(details transaction-package "$component" 3 | sed "s/^{/{\"revision\":\"$revision\",/")"
edit_one="$(request save "'$package'" 7 "$edit_payload")"
edit_two="$(request save "'$package'" 8 "$edit_payload")"

# Hold the winning transaction open and wait until its connection reaches
# PgSleep, then issue a competing RPC from a separate psql connection.
race(){
 local winner="$1" loser="$2" expected="$3" worker ready=0
 sql -qc "set application_name='package_fixture_winner'; begin; $winner select pg_sleep(1.5); commit;" >"$root/package-race.log" 2>&1 &
 worker=$!
 for attempt in $(seq 1 40); do
  if [[ "$(q "select count(*) from pg_stat_activity where application_name='package_fixture_winner' and wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
 done
 eq "$ready" 1 'winning session holds the package lock'
 reject "$loser" "$expected"
 wait "$worker"
}
race "$edit_one" "$edit_two" 'This package changed'
eq "$(state)" 'draft:3' 'one editor wins and component set is intact'
revision="$(q "select updated_at from rental_bundles where id='$package'")"
next_edit="$(details transaction-package "$component" 4 | sed "s/^{/{\"revision\":\"$revision\",/")"
publish_payload="$(printf '{"status":"published","revision":"%s"}' "$revision")"
race "$(request save "'$package'" 16 "$next_edit")" "$(request status "'$package'" 17 "$publish_payload")" 'This package changed'
eq "$(state)" 'draft:4' 'publication with stale components was rejected'
race "$(request status "'$package'" 9 '{"status":"published"}')" "$edit_two" 'This package changed'
eq "$(state)" 'published:4' 'publish wins without component mutation'
reject "$(request save "'$package'" 10 "$(details transaction-package "$component" 4)")" 'Only draft'
q "$(request status "'$package'" 11 '{"status":"draft"}')" >/dev/null
race "$(request status "'$package'" 12 '{"status":"archived"}')" "$(request save "'$package'" 13 "$(details transaction-package "$component" 4)")" 'Only draft'
eq "$(state)" 'archived:4' 'archive wins with saved components intact'
reject "$(request status "'$package'" 14 '{"status":"published"}')" 'transition is unavailable'
reject "$(request presentation "'$package'" 15 '{"imageUrl":null}')" 'current package status'
eq "$(q "select to_jsonb(s) from booking_bundle_selections s where bundle_id='$package'")" "$snapshot" 'historical booking snapshot is unchanged'
echo 'Transactional package PostgreSQL fixture passed, including independent-session edit, publish and archive races.'
