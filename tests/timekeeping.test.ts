import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {payableMinutes,regularAndOvertime,shiftMinutes} from "../lib/timekeeping.ts";
const migration=readFileSync("supabase/migrations/20261128000400_workforce_timekeeping_foundation.sql","utf8");
test("time calculations preserve paid work and exclude only unpaid breaks",()=>{const shift={clockInAt:"2026-11-02T06:00:00Z",clockOutAt:"2026-11-02T14:30:00Z",breaks:[{startedAt:"2026-11-02T09:00:00Z",endedAt:"2026-11-02T09:15:00Z",paid:true},{startedAt:"2026-11-02T12:00:00Z",endedAt:"2026-11-02T12:30:00Z",paid:false}]};assert.equal(shiftMinutes(shift),510);assert.equal(payableMinutes(shift),480);assert.deepEqual(regularAndOvertime(2500,2400),{regularMinutes:2400,overtimeMinutes:100});});
test("migration protects tenant boundaries, idempotency and immutable events",()=>{assert.match(migration,/time_shifts_one_open_employee/);assert.match(migration,/unique\(business_id,employee_id,client_request_id,event_type\)/);assert.match(migration,/Active employee identity required/);assert.match(migration,/pg_advisory_xact_lock/);assert.match(migration,/revoke all on function public\.timekeeping_clock_in/);assert.doesNotMatch(migration,/create policy .*time_punch_events.* for all/);});
