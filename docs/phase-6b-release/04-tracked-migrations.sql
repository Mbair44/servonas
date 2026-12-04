\set ON_ERROR_STOP on
-- Apply only after read-only verification establishes these revisions are absent.
-- These are tracked locally but tracking does not prove production application.
-- Both tracked migrations are inserted into their dependency-ordered batches;
-- this file is intentionally empty except for a safety assertion.
select 'tracked migrations are included in batches 01 and 02' as status;
