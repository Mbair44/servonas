import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const tables = [
  ["agreement_acceptances","admins manage agreement acceptances"],
  ["blocked_dates","admins manage blocked dates"],
  ["booking_items","admins manage booking items"],
  ["bookings","admins manage bookings"],
  ["inventory_items","admins manage inventory"],
  ["payments","admins manage payments"],
  ["rental_agreements","admins manage agreements"],
] as const;
const uid = (n:number) => `00000000-0000-0000-0000-${String(n).padStart(12,"0")}`;
const migration = new URL("../supabase/migrations/20261216213009_harden_legacy_platform_admin_policies.sql",import.meta.url);

async function fixture() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon,service_role;
      create table public.admin_users(user_id uuid primary key references auth.users(id),created_at timestamptz default now());
      alter table public.admin_users enable row level security;
      create policy "admins read own admin record" on public.admin_users for select to authenticated using(user_id=auth.uid());
      create table public.business_members(business_id uuid,user_id uuid,role text);
      create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean
        language sql stable security definer set search_path=public as $$
        select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles)); $$;
      create function public.is_business_member(p_business_id uuid) returns boolean
        language sql stable security definer set search_path=public as $$
        select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid()); $$;
      create function public.is_servonas_platform_admin() returns boolean language sql as $$ select false $$;
    `);
    for (const [table,policy] of tables) {
      await db.exec(`
        create table public.${table}(id int primary key,business_id uuid not null,active boolean not null default false);
        alter table public.${table} enable row level security;
        grant select,insert,update,delete on public.${table} to authenticated;
        grant select on public.${table} to anon;
        create policy "${policy}" on public.${table} for all to authenticated
          using (exists(select 1 from public.admin_users a where a.user_id=auth.uid()))
          with check (exists(select 1 from public.admin_users a where a.user_id=auth.uid()));
      `);
    }
    // Additional policies match the production policies on these tables.
    await db.exec(`
      create policy "managers can view rental bookings" on public.bookings for select to authenticated
        using (has_business_role(business_id,array['owner','admin','manager']));
      create policy "managers can manage rental inventory" on public.inventory_items for all to authenticated
        using (has_business_role(business_id,array['owner','admin','manager']))
        with check (has_business_role(business_id,array['owner','admin','manager']));
      create policy "members can view rental inventory" on public.inventory_items for select to authenticated using(is_business_member(business_id));
      create policy "public can read active inventory" on public.inventory_items for select to anon,authenticated using(active);
      create policy "authorized administrators manage payments" on public.payments for all to authenticated
        using(has_business_role(business_id,array['owner','admin'])) with check(has_business_role(business_id,array['owner','admin']));
      create policy "authorized administrators read payments" on public.payments for select to authenticated
        using(has_business_role(business_id,array['owner','admin']));
      create policy "public can read active agreement" on public.rental_agreements for select to anon,authenticated using(active);
    `);
    for(let n=1;n<=8;n++) await db.query("insert into auth.users values($1,now(),null,null)",[uid(n)]);
    await db.query("update auth.users set email_confirmed_at=null where id=$1",[uid(2)]);
    await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[uid(3)]);
    for(const n of [1,2,3]) await db.query("insert into public.admin_users(user_id) values($1)",[uid(n)]);
    for(const [n,role] of [[5,"owner"],[6,"admin"],[7,"staff"],[8,"manager"]] as const)
      await db.query("insert into public.business_members values($1,$2,$3)",[uid(100),uid(n),role]);
    for(const [table] of tables)
      await db.query(`insert into public.${table}(id,business_id) values(1,$1),(2,$2)`,[uid(100),uid(200)]);
    const original = await readFile(new URL("../supabase/migrations/20261216183334_require_explicit_platform_admin_entitlement.sql",import.meta.url),"utf8");
    await db.exec(original);
    return db;
  } catch (e) {await db.close();throw e;}
}

async function probe(db:PGlite,actor:number) {
  await db.exec("begin; set local role authenticated");
  try {
    await db.query("select set_config('test.actor',$1,true)",[uid(actor)]);
    const results: Record<string,unknown> = {};
    for(const [table] of tables) {
      const outcomes: unknown[] = [];
      for(const [sql,args] of [
        [`select id from public.${table} order by id`,[]],
        [`update public.${table} set active=active where id=1 returning id`,[]],
        [`delete from public.${table} where id=1 returning id`,[]],
        [`insert into public.${table}(id,business_id) values(3,$1) returning id`,[uid(100)]],
        [`insert into public.${table}(id,business_id) values(3,$1) returning id`,[uid(200)]],
      ] as [string, string[]][]) {
        await db.exec("savepoint probe");
        try {outcomes.push((await db.query(sql,args)).rows);}
        catch(e) {
          if(!String(e).includes("row-level security")) throw e;
          outcomes.push("denied");
        } finally {await db.exec("rollback to savepoint probe; release savepoint probe");}
      }
      results[table]=outcomes;
    }
    return results;
  } finally {await db.exec("rollback");}
}

test("legacy platform policies enforce active entitlement and preserve tenant access",async()=>{
  const db=await fixture();
  try {
    const tenantBefore = new Map<number,unknown>();
    for(const n of [4,5,6,7,8]) tenantBefore.set(n,await probe(db,n));
    // Verify the baseline includes legitimate tenant access and enforces tenant boundaries.
    for(const n of [5,6]) {
      const payments=(tenantBefore.get(n) as Record<string,unknown>).payments as unknown[];
      assert.deepEqual(payments[0],[{id:1}]);
      assert.deepEqual(payments[1],[{id:1}]);
      assert.deepEqual(payments[3],[{id:3}]);
      assert.equal(payments[4],"denied");
    }
    const staffInventory=(tenantBefore.get(7) as Record<string,unknown>).inventory_items as unknown[];
    assert.deepEqual(staffInventory[0],[{id:1}]);
    assert.deepEqual(staffInventory[1],[]);
    assert.equal(staffInventory[3],"denied");
    const sql=await readFile(migration,"utf8");
    await db.exec(sql);
    for(const n of [4,5,6,7,8]) assert.deepEqual(await probe(db,n),tenantBefore.get(n),`tenant actor ${n}`);
    const admin=await probe(db,1);
    for(const [table] of tables) {
      const operations=admin[table] as unknown[];
      assert.deepEqual(operations[0],[{id:1},{id:2}],table);
      assert.deepEqual(operations.slice(1),[[{id:1}],[{id:1}],[{id:3}],[{id:3}]],table);
    }
    for(const n of [2,3,4]) {
      const result=await probe(db,n);
      for(const [table] of tables) assert.deepEqual(result[table],[[],[],[],"denied","denied"],`actor ${n}: ${table}`);
    }
    // A previously entitled account must lose platform access immediately
    // when its current Auth record is banned or unconfirmed.
    await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[uid(1)]);
    const banned=await probe(db,1);
    for(const [table] of tables) assert.deepEqual(banned[table],[[],[],[],"denied","denied"]);
    await db.query("update auth.users set banned_until=null,email_confirmed_at=null where id=$1",[uid(1)]);
    const unconfirmed=await probe(db,1);
    for(const [table] of tables) assert.deepEqual(unconfirmed[table],[[],[],[],"denied","denied"]);
    const policies=(await db.query<{tablename:string;policyname:string;cmd:string;roles:string[];qual:string;with_check:string}>(
      "select tablename,policyname,cmd,roles,qual,with_check from pg_policies where qual like '%is_servonas_platform_admin()%' order by tablename")).rows;
    assert.equal(policies.length,7);
    for(const p of policies) {
      assert.equal(p.cmd,"ALL"); assert.deepEqual(p.roles,["authenticated"]);
      assert.match(p.qual,/is_servonas_platform_admin/); assert.match(p.with_check,/is_servonas_platform_admin/);
    }
  } finally {await db.close();}
});

test("migration aborts atomically if a legacy policy has drifted",async()=>{
  const db=await fixture();
  try {
    await db.exec('alter policy "admins manage payments" on public.payments using (true)');
    await assert.rejects(()=>readFile(migration,"utf8").then(sql=>db.exec(sql)),/Unexpected policy definition/);
    await db.exec("rollback");
    const p=(await db.query<{qual:string}>("select qual from pg_policies where tablename='bookings' and policyname='admins manage bookings'")).rows[0];
    assert.match(p.qual,/admin_users/);
  } finally {await db.close();}
});
