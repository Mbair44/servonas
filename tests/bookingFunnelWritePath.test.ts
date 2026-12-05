import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("booking funnel route persists service_id and structured diagnostics",async()=>{
 const route=await read("app/api/public-booking/[businessSlug]/funnel/route.ts");
 assert.match(route,/const diagnosticsEnabled=\(\)=>process\.env\.BOOKING_FUNNEL_DIAGNOSTICS==="1"/);
 assert.match(route,/const serviceId=clean\(body\.serviceId,100\)\|\|clean\(metadata\.service_id,100\)\|\|null/);
 assert.match(route,/service_id:serviceId/);
 assert.match(route,/stage:"session_upsert"/);
 assert.match(route,/stage:"event_insert"/);
 assert.match(route,/hasFbclid:Boolean\(attribution\.fbclid\)/);
 assert.match(route,/bookingSettings\?\.business_id/);
 assert.match(route,/business_website_settings/);
  assert.match(route,/\.eq\("status","published"\)/);
 assert.match(route,/\.from\("businesses"\)\.select\("id"\)\.ilike\("slug",businessSlug\)/);
 assert.match(route,/const diagnosticResponse=/);
 assert.match(route,/reason:"business_slug_unresolved"/);
 assert.match(route,/reason:"event_insert_failed"/);
 assert.match(route,/diagnosticResponse\("session_upsert_failed",500\)/);
 assert.match(route,/diagnosticResponse\("session_parent_insert_failed",500\)/);
 assert.match(route,/rpc\("upsert_booking_attribution_session"/);
});

test("promotion landing views use the lifecycle-safe sender and report anonymous funnel sessions",async()=>{
 const [tracker,route]=await Promise.all([read("components/TenantBookingFunnelTracker.tsx"),read("app/api/public-booking/[businessSlug]/funnel/route.ts")]);
 assert.match(tracker,/beacon: landingType === "promotion"/);
 assert.match(tracker,/const funnelMeasurementAllowed=\(\)=>/);
 assert.match(tracker,/const funnelMeasurementAllowed=\(\)=>true/);
 assert.match(tracker,/firstPartyFunnelIndependentOfConsent: true/);
 assert.match(tracker,/reason: "client_deduped"/);
 assert.match(tracker,/x-servonas-funnel-result/);
 assert.match(route,/\["promotion_landing_view","landing_page_view","landing_view"\]\.includes\(event\)/);
});

test("first-party funnel measurement is not gated by the analytics preference",async()=>{
 const [tracker,route]=await Promise.all([
  read("components/TenantBookingFunnelTracker.tsx"),
  read("app/api/public-booking/[businessSlug]/funnel/route.ts"),
 ]);
 assert.match(tracker,/normalized==="accepted"&&!sent\.current/);
 assert.doesNotMatch(tracker,/analytics_consent_not_granted_or_default_measurement_disabled/);
 assert.doesNotMatch(route,/defaultMeasurementEnabledForBusiness/);
 assert.doesNotMatch(route,/analytics_consent_not_granted_or_default_measurement_disabled/);
 assert.match(route,/body\.analyticsConsent==="granted"&&validSessionId\(body\.visitorId\)/);
 assert.doesNotMatch(tracker,/defaultMeasurementEnabled/);
});

test("first-party booking funnel has an independent operational feature flag",async()=>{
 const flags=await read("lib/optionalAnalytics.ts");
 const publicFunnel=flags.match(/export function publicBookingFunnelEnabled\(\)\{([\s\S]*?)\n\}/)?.[1]??"";
 assert.match(publicFunnel,/NEXT_PUBLIC_DISABLE_BOOKING_FUNNEL_ANALYTICS/);
 assert.doesNotMatch(publicFunnel,/NEXT_PUBLIC_DISABLE_OPTIONAL_ANALYTICS/);
});

test("database event constraint includes every event accepted by the application",async()=>{
 const [eventsSource,migration]=await Promise.all([read("lib/bookingFunnel.ts"),read("supabase/migrations/20261010000100_booking_funnel_abandonment_events.sql")]);
 const declaration=eventsSource.match(/bookingFunnelEvents=\[(.*?)\] as const/s)?.[1]??"";
 const events=[...declaration.matchAll(/"([a-z_]+)"/g)].map(match=>match[1]);
 const constraint=migration.match(/check \(event_name in \((.*?)\)\);/s)?.[1]??"";
 const allowed=[...constraint.matchAll(/'([a-z_]+)'/g)].map(match=>match[1]);
 assert.ok(events.includes("button_click"));
 assert.deepEqual(new Set(allowed),new Set(events));
 assert.equal(allowed.length,events.length,"the constraint must neither omit events nor admit unknown events");
 for(const event of ["booking_date_selection_started","initiate_checkout","promotion_inventory_viewed","customer_info_started","final_price_presented"])assert.ok(allowed.includes(event));
 assert.match(migration,/drop constraint if exists booking_funnel_events_event_name_check/);
});

test("promotion inventory views may describe a result set without one item or service id",async()=>{
 const [schema,booking]=await Promise.all([read("supabase/migrations/20260817000100_booking_funnel_attribution.sql"),read("components/PartyRentalBookingClient.tsx")]);
 assert.match(schema,/inventory_item_id uuid references/);
 assert.doesNotMatch(schema,/inventory_item_id uuid not null/);
 assert.match(booking,/trackBookingFunnel\(businessSlug,availableIds\.length\?"promotion_inventory_viewed":"promotion_no_inventory_available",\{metadata:/);
});

test("booking tracker payload can carry service identifiers for service funnels",async()=>{
 const tracker=await read("components/TenantBookingFunnelTracker.tsx");
 const bookingForm=await read("components/PublicBookingForm.tsx");
 const requestForm=await read("components/WebsiteRequestForm.tsx");
 assert.match(tracker,/type TrackBookingFunnelOptions = \{ inventoryItemId\?: string; serviceId\?: string; metadata\?: Record<string, unknown>; touchOnly\?: boolean; beacon\?: boolean \}/);
 assert.match(tracker,/serviceId: options\.serviceId/);
 assert.match(tracker,/usePathname\(\)/);
 assert.match(tracker,/useSearchParams\(\)/);
 assert.match(tracker,/trackBookingFunnel\(businessSlug, "form_start"/);
 assert.match(tracker,/trackBookingFunnel\(businessSlug, "product_service_selection"/);
 assert.match(bookingForm,/trackBookingFunnel\(props\.publicSlug,"service_view",\{serviceId/);
 assert.match(tracker,/const isEmbeddedBooking = \(\) => new URLSearchParams\(location\.search\)\.get\("embed"\) === "1";/);
 assert.match(tracker,/pageTypeForPath\(location\.pathname\) === "booking" && !isEmbeddedBooking\(\)/);
 assert.match(bookingForm,/if\(!props\.embedded\)trackBookingFunnel\(props\.publicSlug,"booking_started",\{metadata:\{surface:"public_booking_form",entry:"booking_page"\}\}\)/);
 assert.match(bookingForm,/trackBookingFunnel\(props\.publicSlug,"availability_check",\{serviceId/);
 assert.match(bookingForm,/trackBookingFunnel\(props\.publicSlug,"customer_info_started",\{serviceId/);
 assert.match(bookingForm,/trackBookingFunnel\(props\.publicSlug,"delivery_address_entered",\{serviceId/);
 assert.match(requestForm,/trackBookingFunnel\(businessSlug,"service_view",\{serviceId:event\.target\.value/);
});

test("booking tracker decorates both embedded and full booking URLs with the stored attribution session and params",async()=>{
 const tracker=await read("components/TenantBookingFunnelTracker.tsx");
 assert.match(tracker,/const bookingPathFor = \(slug: string\) =>/);
 assert.match(tracker,/const bookingCheckoutPathFor = \(slug: string\) =>/);
 assert.match(tracker,/pathname === bookingPathFor\(slug\) \|\| pathname === bookingCheckoutPathFor\(slug\)/);
 assert.match(tracker,/if \(!url\.searchParams\.has\("sv_at"\)\) url\.searchParams\.set\("sv_at", state\.sessionId\);/);
 assert.match(tracker,/for \(const \[name, value\] of Object\.entries\(state\.attribution\)\) if \(value && !url\.searchParams\.has\(name\)\) url\.searchParams\.set\(name, value\);/);
 assert.match(tracker,/querySelectorAll<HTMLAnchorElement \| HTMLIFrameElement>\("a\[href\],iframe\[src\]"\)/);
 assert.match(tracker,/trackBookingFunnel\(businessSlug, "session_heartbeat"/);
 assert.match(tracker,/touchOnly: true, beacon: isFinal/);
 assert.match(tracker,/active_duration_increment_milliseconds: activeMilliseconds/);
 assert.match(tracker,/const activeHeartbeatMs = 30_000/);
 assert.match(tracker,/shouldCountPageAsActive = \(visibilityState: string, focused: boolean\) => visibilityState === "visible" \|\| focused/);
 assert.match(tracker,/window\.addEventListener\("pagehide", onPageHide\)/);
 assert.match(tracker,/document\.visibilityState === "hidden"\) flush\("visibility_hidden", true\)/);
});

test("booking attribution migration preserves fbclid and immutable landing metadata on snapshots",async()=>{
 const migration=await read("supabase/migrations/20260830000100_booking_funnel_meta_attribution_backfill.sql");
 const funnelPage=await read("app/app/[businessSlug]/marketing/funnel/page.tsx");
 const bookingFunnel=await read("lib/bookingFunnel.ts");
 assert.match(migration,/add column if not exists fbclid text/);
 assert.match(migration,/add column if not exists first_landing_url text/);
 assert.match(migration,/update public\.booking_attribution_snapshots snapshots/);
 assert.match(bookingFunnel,/select\("id,first_landing_url,first_landing_path,first_referrer,gclid,gbraid,wbraid,fbclid,utm_source,utm_medium,utm_campaign,utm_content,utm_term,utm_id,visitor_id"\)/);
 assert.match(funnelPage,/booking_attribution_sessions\(utm_source,utm_medium,utm_campaign,utm_content,utm_term,utm_id,first_referrer,first_landing_url,first_landing_path,gclid,gbraid,wbraid,fbclid/);
  assert.match(funnelPage,/gclid,gbraid,wbraid,fbclid,first_touch,last_touch,last_non_direct_touch,attribution_status/);
});

test("booking funnel route updates session metrics without inflating event counts",async()=>{
 const route=await read("app/api/public-booking/[businessSlug]/funnel/route.ts");
  const migration=await read("supabase/migrations/20260831000400_booking_funnel_session_engagement.sql");
  const timingMigration=await read("supabase/migrations/20260902000200_booking_funnel_duration_quality.sql");
  const atomicMigration=await read("supabase/migrations/20261002000100_atomic_booking_attribution_session_upsert.sql");
  const qualityMigration=await read("supabase/migrations/20260903000200_booking_funnel_session_quality.sql");
 assert.match(route,/touchOnly:Boolean\(body\.touchOnly\)/);
 assert.match(route,/if\(body\.touchOnly\|\|event==="session_heartbeat"\)return diagnosticResponse\("session_touched"\);/);
 assert.match(atomicMigration,/total_session_duration_seconds/);
 assert.match(atomicMigration,/engaged_duration_seconds/);
 assert.match(atomicMigration,/page_count/);
 assert.match(atomicMigration,/engaged_page_count/);
 assert.match(migration,/add column if not exists total_session_duration_seconds integer not null default 0/);
 assert.match(migration,/add column if not exists engaged_duration_seconds integer not null default 0/);
 assert.match(route,/active_duration_increment_milliseconds/);
 assert.match(route,/duration_final_flush_received/);
 assert.match(route,/duration_source/);
 assert.match(route,/first_interaction_type/);
 assert.match(atomicMigration,/meaningful_interaction_count/);
 assert.match(route,/automated_classification/);
 assert.match(route,/duration_increment_milliseconds:metricUpdate\.incrementMilliseconds/);
 assert.match(route,/automationClassification/);
 assert.match(timingMigration,/total_session_duration_milliseconds bigint/);
 assert.match(timingMigration,/duration_final_flush_received boolean not null default false/);
 assert.match(qualityMigration,/time_to_first_interaction_milliseconds bigint/);
 assert.match(qualityMigration,/automated_classification text not null default 'unknown'/);
 assert.match(qualityMigration,/meaningful_interaction_count integer not null default 0/);
});

test("session upsert targets the tenant-scoped key and is safe for concurrent retries",async()=>{
 const migration=await read("supabase/migrations/20261002000100_atomic_booking_attribution_session_upsert.sql");
 assert.match(migration,/on conflict \(business_id,id\) do update set/);
 assert.doesNotMatch(migration,/on conflict \(id\) do update/);
 assert.match(migration,/atomic INSERT \.\.\. ON CONFLICT serializes concurrent creation/);
 assert.doesNotMatch(migration,/if not found then[\s\S]*Booking attribution session belongs to another business/);
 for(const field of ["gclid","gbraid","wbraid","fbclid","utm_source","utm_medium","utm_campaign","utm_content","utm_term","utm_id"]){
  assert.match(migration,new RegExp(`coalesce\\(public\\.booking_attribution_sessions\\.${field},excluded\\.${field}\\)`));
 }
 assert.match(migration,/meaningful_interaction_count=greatest/);
});

test("session and funnel event writes remain idempotent under repeated requests",async()=>{
 const [route,schema]=await Promise.all([read("app/api/public-booking/[businessSlug]/funnel/route.ts"),read("supabase/migrations/20260817000100_booking_funnel_attribution.sql")]);
 assert.match(route,/rpc\("upsert_booking_attribution_session"/);
 assert.match(route,/eventKeyFor/);
 assert.match(route,/error\.code!=="23505"/);
 assert.match(schema,/event_key text unique/);
});
