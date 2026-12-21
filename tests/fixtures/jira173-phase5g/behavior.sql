\set ON_ERROR_STOP on
create function public.expect_denied(statement text) returns void language plpgsql as $$
begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'Expected permission denial: %',statement;
end $$;
create function public.assert_true(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'Assertion failed: %',label; end if; end $$;
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select assert_true(rental_return_context(test_id('b'),test_id('j1')) is not null,'pickup-only context');
select expect_denied($q$select rental_return_context(test_id('other'),test_id('j1'))$q$);
-- A pickup assignee cannot use the grant for another booking or tenant.
select expect_denied($q$select rental_return_context(test_id('b'),test_id('missing'))$q$);
select set_config('request.jwt.claim.sub',test_id('delivery')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select expect_denied($q$select record_rental_return(test_id('b'),test_id('j1'),test_id('r0'),'bad','returned')$q$);
select set_config('request.jwt.claim.sub',test_id('inactive')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select set_config('request.jwt.claim.sub',test_id('unassigned')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select set_config('request.jwt.claim.sub',test_id('outsider')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select set_config('request.jwt.claim.sub',test_id('parent')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select assert_true(rental_return_context(test_id('b'),test_id('j3')) is not null,'legacy parent without assigned pickup');
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j2'))$q$);
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
select assert_true(rental_return_context(test_id('b'),test_id('j2')) is not null,'owner');
select set_config('request.jwt.claim.sub',test_id('admin')::text,false);
select assert_true(rental_return_context(test_id('b'),test_id('j2')) is not null,'admin');
select set_config('request.jwt.claim.sub',test_id('manager')::text,false);
select assert_true(rental_return_context(test_id('b'),test_id('j2')) is not null,'manager');
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select assert_true(record_rental_return(test_id('b'),test_id('j2'),test_id('exception'),
 rental_return_context(test_id('b'),test_id('j2'))->>'fingerprint','exception',
 jsonb_build_array(jsonb_build_object('key','inventory:'||test_id('item')::text,'returned',0,'damaged',1,'missing',1)))->>'outcome'='exception','missing and damaged');
select expect_denied($q$select record_rental_return(test_id('b'),test_id('j2'),test_id('return2'),rental_return_context(test_id('b'),test_id('j2'))->>'fingerprint','returned')$q$);
select assert_true(record_rental_return(test_id('b'),test_id('j1'),test_id('return1'),
 rental_return_context(test_id('b'),test_id('j1'))->>'fingerprint','returned')->>'outcome'='returned','physical return');
select assert_true(record_rental_return(test_id('b'),test_id('j1'),test_id('return1'),
 rental_return_context(test_id('b'),test_id('j1'))->>'fingerprint','returned')->>'replayed'='true','idempotent replay');
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
select assert_true(record_rental_return(test_id('b'),test_id('j2'),test_id('resolve'),
 rental_return_context(test_id('b'),test_id('j2'))->>'fingerprint','returned',null,'Office reviewed')->>'outcome'='returned','office resolution');
reset role;
delete from business_members where business_id=test_id('b') and user_id=test_id('pickup');
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j3'))$q$);
select expect_denied($q$select record_rental_return(test_id('b'),test_id('j3'),test_id('revoked'),'bad','returned')$q$);
reset role;
insert into business_members values(test_id('b'),test_id('pickup'),'staff');
