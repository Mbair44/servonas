import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('disposable admin fixture allows the unchanged security migrations to run', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table public.blocked_dates(id uuid primary key);
      create table public.booking_items(id uuid primary key);
      create table public.bookings(id uuid primary key);
      create table public.inventory_items(id uuid primary key);
      create table public.payments(id uuid primary key);
    `);
    await db.exec(await read('scripts/jira171_disposable_platform_admin_fixture.sql'));
    await db.exec(await read('supabase/migrations/20261216183334_require_explicit_platform_admin_entitlement.sql'));
    await db.exec(await read('supabase/migrations/20261216213009_harden_legacy_platform_admin_policies.sql'));
    const result = await db.query(`select count(*)::int as n from pg_policies where schemaname='public' and qual='is_servonas_platform_admin()'`);
    assert.equal(result.rows[0].n, 7);
  } finally {
    await db.close();
  }
});
