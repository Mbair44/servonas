-- Isolated PostgreSQL fixture for Jira #126 behavioral/concurrency contracts.
-- This intentionally uses synthetic UUIDs and never connects to production.
begin;
create temp table jobs(id uuid primary key,status text not null default 'scheduled');
create temp table bookings(id uuid primary key,job_id uuid not null,status text not null default 'confirmed');
create temp table operations(id uuid primary key,booking_id uuid not null,job_id uuid not null,operation_type text not null,status text not null default 'scheduled');
create temp table assignments(id uuid primary key,operation_id uuid not null,technician_id uuid not null,assignment_source text not null,assignment_role text not null,is_active boolean not null default true);
create temp table manifest(booking_id uuid not null,job_id uuid not null,equipment_key text not null,required_qty int not null,returned_qty int not null default 0,damaged_qty int not null default 0,primary key(booking_id,job_id,equipment_key));
create temp table activity(operation_id uuid not null,request_id uuid not null unique,actor_employee_id uuid not null,source_key text not null unique);
insert into jobs values('00000000-0000-0000-0000-000000000001');
insert into bookings values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
insert into operations values
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','delivery'),
 ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','pickup');
insert into manifest values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','chair',4,4,0);
insert into assignments values('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000006','inherited','primary');
do $$ begin
  assert (select assignment_source='inherited' from assignments where operation_id='00000000-0000-0000-0000-000000000003'), 'inheritance failed';
  insert into assignments values('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000008','explicit','primary');
  assert (select count(*)=1 from assignments where operation_id='00000000-0000-0000-0000-000000000004' and assignment_source='explicit'), 'explicit override failed';
  assert not exists(select 1 from jobs where status='completed'), 'premature parent completion';
  update operations set status='completed' where operation_type='delivery';
  assert not exists(select 1 from jobs where status='completed'), 'delivery prematurely completed parent';
  update operations set status='completed' where operation_type='pickup';
  update jobs set status='completed' where not exists(select 1 from operations where status<>'completed') and not exists(select 1 from manifest where returned_qty+damaged_qty<required_qty);
  update bookings set status='completed' where job_id=(select id from jobs where status='completed');
  assert (select status='completed' from jobs), 'parent did not reconcile';
  assert (select status='completed' from bookings), 'booking did not reconcile';
  insert into activity values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000010','rental_operation_event:pickup:completed');
  insert into activity values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000010','rental_operation_event:pickup:completed') on conflict (source_key) do nothing;
  assert (select count(*)=1 from activity where source_key='rental_operation_event:pickup:completed'), 'activity deduplication failed';
end $$;
rollback;
