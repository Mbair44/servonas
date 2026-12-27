-- Local proposal. Integrate every worker before relying on this contract.
-- Private schema, no public grants. Installation requires separate approval.
begin;
create schema release_drain;
revoke all on schema release_drain from public;
create table release_drain.control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default true, generation bigint not null default 0
);
insert into release_drain.control default values;
create table release_drain.workers (
 worker text primary key, acknowledged_generation bigint
);
create table release_drain.claims (
 claim_id uuid primary key, worker text not null references release_drain.workers,
 generation bigint not null, state text not null check(state in ('active','settled','unknown')),
 started_at timestamptz not null default clock_timestamp(), finished_at timestamptz
);
create function release_drain.claim(p_worker text,p_claim uuid) returns boolean
language plpgsql set search_path=pg_catalog,release_drain as $$
declare c release_drain.control;
begin
 select * into strict c from release_drain.control where singleton for update;
 if c.paused or not exists(select 1 from release_drain.workers where worker=p_worker) then return false; end if;
 insert into release_drain.claims(claim_id,worker,generation,state)
 values(p_claim,p_worker,c.generation,'active') on conflict do nothing;
 return found;
end $$;
create function release_drain.pause() returns bigint language plpgsql
set search_path=pg_catalog,release_drain as $$
declare g bigint;
begin
 update release_drain.control set paused=true,generation=generation+1 where singleton returning generation into strict g;
 return g;
end $$;
create function release_drain.ack(p_worker text,p_generation bigint) returns boolean language plpgsql
set search_path=pg_catalog,release_drain as $$
begin
 perform 1 from release_drain.control where singleton and paused and generation=p_generation for update;
 if not found then return false; end if;
 update release_drain.workers set acknowledged_generation=p_generation where worker=p_worker;
 return found;
end $$;
create function release_drain.finish(p_claim uuid,p_state text) returns boolean language plpgsql
set search_path=pg_catalog,release_drain as $$
begin
 if p_state not in ('settled','unknown') then raise exception 'Invalid outcome'; end if;
 update release_drain.claims set state=p_state,finished_at=clock_timestamp()
 where claim_id=p_claim and state='active';
 return found;
end $$;
create function release_drain.drained() returns boolean language sql stable
set search_path=pg_catalog,release_drain as $$
 select paused and exists(select 1 from release_drain.workers)
 and not exists(select 1 from release_drain.workers w where w.acknowledged_generation is distinct from c.generation)
 and not exists(select 1 from release_drain.claims where state in ('active','unknown'))
 from release_drain.control c where singleton
$$;
create function release_drain.resume() returns boolean language plpgsql
set search_path=pg_catalog,release_drain as $$
begin
 perform 1 from release_drain.control where singleton for update;
 if not release_drain.drained() then return false; end if;
 update release_drain.control set paused=false where singleton;
 return true;
end $$;
-- Operator-only review. The caller must independently verify provider evidence.
create table release_drain.review (
 claim_id uuid primary key references release_drain.claims, evidence_ref text not null,
 reviewed_by name not null, reviewed_at timestamptz not null default clock_timestamp()
);
create function release_drain.resolve_unknown(p_claim uuid,p_evidence_ref text) returns boolean
language plpgsql set search_path=pg_catalog,release_drain as $$
begin
 if nullif(btrim(p_evidence_ref),'') is null then raise exception 'Evidence reference required'; end if;
 update release_drain.claims set state='settled',finished_at=clock_timestamp()
 where claim_id=p_claim and state='unknown';
 if not found then return false; end if;
 insert into release_drain.review(claim_id,evidence_ref,reviewed_by)
 values(p_claim,p_evidence_ref,session_user);
 return true;
end $$;
revoke all on all tables in schema release_drain from public;
revoke all on all functions in schema release_drain from public;
commit;
