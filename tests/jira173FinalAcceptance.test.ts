import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedRentalDeposit,rentalJobPaymentStatus} from '../lib/rentalDepositFulfillment.ts';
import {nextRentalAction} from '../packages/shared/src/rental-next-action.ts';
import {parseBookingListFilters,bookingCursorScope} from '../lib/mobileBookingList.ts';
import {rentalPeriodLabel} from '../apps/mobile/lib/booking-list-state.ts';
const input={booking:{status:'pending_payment',total:21119,deposit:10560,paid:0,sessionId:'session',agreementAccepted:true,reconciliationClear:true},session:{id:'session',total:21119,amount:10560,currency:'usd',accountMatches:true},attempt:{amount:10560,accountMatches:true},ledgerMatches:false};
test('verified deposit confirms once even after the ledger trigger updated paid',()=>{
 assert.equal(verifiedRentalDeposit(input),10560);
 assert.equal(verifiedRentalDeposit({...input,booking:{...input.booking,paid:10560},ledgerMatches:true}),10560);
 assert.equal(verifiedRentalDeposit({...input,booking:{...input.booking,status:'confirmed',paid:10560},ledgerMatches:true}),10560);
 assert.equal(verifiedRentalDeposit({...input,booking:{...input.booking,deposit:21119},session:{...input.session,amount:21119},attempt:{amount:21119,accountMatches:true}}),21119);
});
test('invalid, stale, unverified and unaccepted deposits fail closed',()=>{
 for(const v of [{...input,booking:{...input.booking,agreementAccepted:false}},{...input,booking:{...input.booking,status:'expired'}},{...input,booking:{...input.booking,reconciliationClear:false}},
 {...input,session:{...input.session,accountMatches:false}},{...input,attempt:null},{...input,session:{...input.session,id:'other'}},
 {...input,booking:{...input.booking,paid:10560}},{...input,session:{...input.session,amount:100}}])assert.throws(()=>verifiedRentalDeposit(v));
});
test('job status follows verified balances independent of assignment',()=>{
 assert.equal(rentalJobPaymentStatus(21119,10560,10559),'partially_paid');assert.equal(rentalJobPaymentStatus(21119,21119,0),'paid');
 assert.equal(rentalJobPaymentStatus(21119,0,21119),'unpaid');assert.equal(rentalJobPaymentStatus(21119,10560,0),null);
});
test('next operation is independent and terminal bookings have no action',()=>{
 const ops=[{type:'pickup' as const,status:'scheduled',employees:['Sam'],startsAt:'2026-12-25T20:00:00Z'},
 {type:'delivery' as const,status:'scheduled',employees:[],startsAt:'2026-12-22T20:00:00Z'}];
 assert.equal(nextRentalAction('confirmed',ops)?.label,'Review delivery assignment');
 ops[1].status='completed';assert.equal(nextRentalAction('confirmed',ops)?.label,'View pickup');
 assert.equal(nextRentalAction('expired',ops),null);assert.equal(nextRentalAction('pending_payment',ops),null);
});
test('visibility filters are validated and bound to cursors',()=>{
 const base=parseBookingListFilters(new URLSearchParams());
 const all=parseBookingListFilters(new URLSearchParams('includeTest=true&includeInactive=true'));
 assert.equal(all.includeTest,true);assert.notEqual(bookingCursorScope(base,'b','u',true,'UTC'),bookingCursorScope(all,'b','u',true,'UTC'));
 assert.throws(()=>parseBookingListFilters(new URLSearchParams('includeTest=1')));
});
test('all-day periods use business timezone',()=>{
 assert.match(rentalPeriodLabel('2026-12-25T07:00:00Z','2026-12-26T06:59:00Z','America/Phoenix'),/Dec 25 · All day/);
 assert.doesNotMatch(rentalPeriodLabel('2026-12-25T16:00:00Z','2026-12-25T20:00:00Z','America/Phoenix'),/All day/);
});
test("custody view is isolated from calendar and financial filters",()=>{
 const parse=(q:string)=>parseBookingListFilters(new URLSearchParams(q));
 assert.equal(parse("range=all&custodyOnly=true&includeTest=true&includeInactive=true").custodyOnly,true);
 assert.throws(()=>parse("range=upcoming&custodyOnly=true"));
 assert.throws(()=>parse("range=all&custodyOnly=true&calendarWindow=true&from=2026-12-01&to=2026-12-02"));
 assert.notEqual(bookingCursorScope(parse("range=all&custodyOnly=true"),"b","u",true,"UTC"),
  bookingCursorScope(parse("range=all"),"b","u",true,"UTC"));
});
