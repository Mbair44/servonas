import test from 'node:test';
import assert from 'node:assert/strict';
import {planRecovery} from './reconcile.mjs';
const scope={endpoint:'we_Fixture',live:true};
const e={...scope,eventId:'evt_One',accountId:'acct_One',type:'payment_intent.succeeded',delivery:'failed'};
const l={eventId:e.eventId,accountId:e.accountId,live:true,type:e.type,status:'processed'};
test('multiple attempts collapse and completed ledger prevents replay',()=>{
 assert.equal(planRecovery([e,e],[l],scope)[0].action,'already_processed');
 assert.equal(planRecovery([e,e],[],scope)[0].action,'candidate_for_authorized_stripe_resend');
});
test('ack without completion and uncertain claims require review',()=>{
 assert.equal(planRecovery([{...e,delivery:'delivered'}],[],scope)[0].action,'review_ack_without_completion');
 assert.equal(planRecovery([e],[{...l,status:'processing'}],scope)[0].action,'review_active_or_expired_claim');
});
test('wrong mode, account scope and type cannot silently replay',()=>{
 assert.throws(()=>planRecovery([{...e,live:false}],[],scope));
 assert.throws(()=>planRecovery([{...e,endpoint:'we_Other'}],[],scope));
 assert.equal(planRecovery([e],[{...l,type:'other'}],scope)[0].action,'review_identity');
});
