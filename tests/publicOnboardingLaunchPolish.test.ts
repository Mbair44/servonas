import test from "node:test";
import assert from "node:assert/strict";
import {publicOnboardingDestination} from "../lib/publicOnboarding";
import {servonasTrialDays} from "../lib/platformBilling";

test("paused public acquisition leads to waitlist, not registration",()=>{
 assert.deepEqual(publicOnboardingDestination(true),{href:"/early-access",label:"Join Early Access"});
});
test("open public acquisition leads to account creation",()=>{
 assert.deepEqual(publicOnboardingDestination(false),{href:"/signup",label:"Create an account"});
});
test("trial defaults to 30 days without changing policy",()=>{
 const previous=process.env.SERVONAS_TRIAL_DAYS;
 try{
  delete process.env.SERVONAS_TRIAL_DAYS;
  assert.equal(servonasTrialDays(),30);
 }finally{
  if(previous===undefined)delete process.env.SERVONAS_TRIAL_DAYS;
  else process.env.SERVONAS_TRIAL_DAYS=previous;
 }
});
