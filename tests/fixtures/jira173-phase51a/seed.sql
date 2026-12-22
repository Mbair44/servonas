insert into businesses(id) values(test_id('b')),(test_id('other'));
insert into business_entitlements(business_id,entitlement_key,status,starts_at)
 values(test_id('b'),'pilot','active',now()-interval '1 day');
insert into business_members values(test_id('b'),test_id('owner'),'owner'),(test_id('b'),test_id('manager'),'manager'),(test_id('b'),test_id('staff'),'staff'),(test_id('other'),test_id('outsider'),'owner'),(test_id('b'),test_id('tech1'),'staff'),(test_id('b'),test_id('tech2'),'staff');
insert into employees values(test_id('e1'),test_id('b'),test_id('tech1'),true,'active',null),(test_id('e2'),test_id('b'),test_id('tech2'),true,'active',null),(test_id('e3'),test_id('other'),test_id('outsider'),false,'inactive',null);
insert into technician_profiles(id,business_id,member_user_id,employee_id,is_active,is_technician,can_be_assigned_jobs) values(test_id('t1'),test_id('b'),test_id('tech1'),test_id('e1'),true,true,true),(test_id('t2'),test_id('b'),test_id('tech2'),test_id('e2'),true,true,true),(test_id('t3'),test_id('other'),test_id('outsider'),test_id('e3'),false,true,true);
insert into jobs(id,business_id,status) values(test_id('j'),test_id('b'),'confirmed'),(test_id('j2'),test_id('other'),'confirmed');
insert into rental_operations values(test_id('d'),test_id('b'),test_id('j'),'delivery','scheduled','2026-12-22 15:00Z','2026-12-22 16:00Z',true),(test_id('p'),test_id('b'),test_id('j'),'pickup','scheduled','2026-12-23 15:00Z','2026-12-23 16:00Z',false);
insert into payment_inventory_snapshot values(test_id('snapshot'),10559,4);
