-- Jira #126: the operation activity projections use these audited event types.
-- Forward-only: retain every pre-existing type and add only the two operation types.
begin;

alter table public.job_timeline_events
  drop constraint if exists job_timeline_events_event_type_check;

alter table public.job_timeline_events
  add constraint job_timeline_events_event_type_check check (event_type in (
    'job_created','job_scheduled','technician_assigned','status_changed',
    'note_added','note_edited','photo_uploaded','photo_removed',
    'job_rescheduled','job_cancelled','job_completed',
    'rental_operation_status','rental_operation_assignment'
  ));

commit;
