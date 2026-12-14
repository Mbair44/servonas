-- Completed-job billing is orchestrated by the application workflow after the
-- status transition commits. The legacy trigger performed invoice creation in
-- the status update transaction and could reject an otherwise valid completion
-- when a recurring job was missing an older pricing snapshot.
drop trigger if exists jobs_bill_completed_recurring_visit on public.jobs;
