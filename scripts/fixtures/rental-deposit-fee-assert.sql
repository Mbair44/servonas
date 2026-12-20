do $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; r uuid; r2 uuid; f integer;
begin
 select reservation_id,fee_cents into r,f from reserve_platform_fee(b,'2026-12-01','2027-01-01','attempt-1',15000,now()+interval '1 hour');
 if f<>450 then raise exception 'incorrect fee'; end if;
 select reservation_id into r2 from reserve_platform_fee(b,'2026-12-01','2027-01-01','attempt-1',15000,now()+interval '1 hour');
 if r<>r2 then raise exception 'duplicate reservation'; end if;
 -- A failed card emits no release. A subsequent successful retry captures the same reservation.
 perform finalize_platform_fee_reservation(r,'pi_1','ch_1','fee_1',450,'event-1');
 perform finalize_platform_fee_reservation(r,'pi_1','ch_1','fee_1',450,'event-duplicate');
 begin
  perform finalize_platform_fee_reservation(r,'pi_other','ch_1','fee_1',450,'event-conflict');
  raise exception 'conflicting identity accepted';
 exception when others then
  if sqlerrm='conflicting identity accepted' then raise; end if;
 end;
 if (select count(*) from platform_fee_ledger where reservation_id=r and event_type='captured')<>1 then raise exception 'duplicate capture'; end if;
 if (select captured_cents from platform_fee_cycles where business_id=b)<>450 then raise exception 'incorrect capture'; end if;
end $$;
