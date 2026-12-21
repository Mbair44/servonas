\set ON_ERROR_STOP on
insert into business_members select test_id('b'),test_id(u),r from (values ('owner','owner'),('admin','admin'),('manager','manager'),('delivery','staff'),('pickup','staff'),('parent','staff'),('inactive','staff'),('unassigned','staff')) v(u,r);
insert into business_members values(test_id('other'),test_id('outsider'),'staff');
insert into employees select test_id('e-'||u),test_id('b'),test_id(u),u<>'inactive' from unnest(array['delivery','pickup','parent','inactive','unassigned']) u;
insert into technician_profiles select test_id('t-'||u),test_id('b'),test_id(u),test_id('e-'||u),true,true,true from unnest(array['delivery','pickup','parent','inactive','unassigned']) u;
insert into jobs(id,business_id) select test_id('j'||n),test_id('b') from generate_series(1,5) n;
insert into bookings select test_id('b'||n),test_id('b'),test_id('j'||n),'confirmed' from generate_series(1,5) n;
insert into rental_operations select test_id('d'||n),test_id('b'),test_id('b'||n),test_id('j'||n),'delivery','scheduled' from generate_series(1,5) n;
insert into rental_operations select test_id('p'||n),test_id('b'),test_id('b'||n),test_id('j'||n),'pickup','scheduled' from generate_series(1,5) n;
insert into rental_operation_assignments select test_id('b'),test_id('d'||n),test_id('t-delivery'),true from generate_series(1,5) n;
insert into rental_operation_assignments select test_id('b'),test_id('p'||n),test_id('t-pickup'),true from generate_series(1,5) n;
insert into rental_operation_assignments values(test_id('b'),test_id('p1'),test_id('t-inactive'),true);
insert into job_assignments values(test_id('b'),test_id('j1'),test_id('t-parent'),true);
insert into inventory_items values(test_id('item'),test_id('b'),'Slide');
insert into booking_inventory_reservations select test_id('b'),test_id('b'||n),test_id('item'),'Slide',2 from generate_series(1,5) n;
insert into employees values(test_id('e-owner'),test_id('b'),test_id('owner'),true);
delete from rental_operation_assignments where operation_id in (test_id('p3'),test_id('d3'));
insert into job_assignments values(test_id('b'),test_id('j3'),test_id('t-parent'),true);
update employees set auth_user_id=null where id=test_id('e-pickup');
