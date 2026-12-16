import test from "node:test";
import assert from "node:assert/strict";
import {AutomaticCheckoutQuoteStore,checkoutPricingKey} from "../lib/automaticCheckoutQuote.ts";
import {checkoutQuoteFingerprint,issueCheckoutQuoteToken,verifyCheckoutQuoteToken,CHECKOUT_QUOTE_LIFETIME_MS} from "../lib/checkoutQuoteToken.ts";

function deferred<T>(){
 let resolve!:(value:T)=>void;
 const promise=new Promise<T>(r=>{resolve=r;});
 return {promise,resolve};
}

test("only pricing and signed identity inputs change the request key",()=>{
 const base={businessSlug:"one",items:[{id:"a",quantity:1},{id:"b",quantity:2}],email:"a@example.com",firstName:"A",notes:"hello",agreementAccepted:true};
 assert.equal(checkoutPricingKey(base,false),checkoutPricingKey({...base,notes:"new",agreementAccepted:false,firstName:"B",items:[...base.items].reverse()},false));
 for(const change of [{businessSlug:"two"},{rentalDate:"2026-12-25"},{items:[{id:"a",quantity:2}]},{promoCode:"SAVE"},{address:"123 Main"},{setupSelected:true},{powerNeed:"generator_request"}])
  assert.notEqual(checkoutPricingKey(base,false),checkoutPricingKey({...base,...change},false));
 assert.notEqual(checkoutPricingKey(base,true),checkoutPricingKey({...base,firstName:"B"},true));
});

test("identical requests share work and reuse a valid quote",async()=>{
 const store=new AutomaticCheckoutQuoteStore<{expiresAt:number;total:number}>(()=>1000);
 const response=deferred<{expiresAt:number;total:number}>();let calls=0;
 const load=()=>{calls++;return response.promise;};
 const first=store.request("cart",load),second=store.request("cart",load);
 assert.equal(first,second);
 response.resolve({expiresAt:10000,total:100});
 assert.equal((await first).total,100);
 assert.equal((await store.request("cart",load)).total,100);
 assert.equal(calls,1);
});

test("rapid changes reject an out of order response and never cache it",async()=>{
 const store=new AutomaticCheckoutQuoteStore<{expiresAt:number;total:number}>(()=>1000);
 const old=deferred<{expiresAt:number;total:number}>();let oldSignal!:AbortSignal;
 const first=store.request("old",signal=>{oldSignal=signal;return old.promise;});
 await Promise.resolve();
 const second=store.request("new",async()=>({expiresAt:10000,total:200}));
 assert.equal(oldSignal.aborted,true);
 assert.equal((await second).total,200);
 old.resolve({expiresAt:10000,total:100});
 await assert.rejects(first);
 assert.equal((await store.request("old",async()=>({expiresAt:10000,total:300}))).total,300);
});

test("expired quotes refresh and failures recover only on a new request",async()=>{
 let now=1000,calls=0;
 const store=new AutomaticCheckoutQuoteStore<{expiresAt:number;total:number}>(()=>now);
 const load=async()=>({expiresAt:now+5000,total:++calls});
 assert.equal((await store.request("cart",load)).total,1);
 now=7000;
 assert.equal((await store.request("cart",load)).total,2);
 store.clear("cart");
 await assert.rejects(store.request("cart",async()=>{calls++;throw Error("tax unavailable");}),/tax unavailable/);
 assert.equal(calls,3);
 assert.equal((await store.request("cart",load)).total,4);
});

test("signed quotes bind tenant, inputs, amounts and payment terms through expiry",()=>{
 const secret="a".repeat(32),now=1700000000000;
 const value={tenant:"one",items:[{id:"rental",quantity:1}],total:100,mode:"deposit"};
 const fingerprint=checkoutQuoteFingerprint(value);
 assert.equal(fingerprint,checkoutQuoteFingerprint({mode:"deposit",total:100,items:value.items,tenant:"one"}));
 const token=issueCheckoutQuoteToken(secret,fingerprint,now);
 assert.equal(verifyCheckoutQuoteToken(secret,fingerprint,token.quoteToken,now),true);
 for(const change of [{tenant:"two"},{total:101},{mode:"full"},{items:[{id:"rental",quantity:2}]}])
  assert.equal(verifyCheckoutQuoteToken(secret,checkoutQuoteFingerprint({...value,...change}),token.quoteToken,now),false);
 assert.equal(verifyCheckoutQuoteToken(secret,fingerprint,token.quoteToken,now+CHECKOUT_QUOTE_LIFETIME_MS),false);
 assert.equal(verifyCheckoutQuoteToken("b".repeat(32),fingerprint,token.quoteToken,now),false);
});

test("a changed breakdown invalidates a signed quote even when the total is unchanged",()=>{
 const secret="a".repeat(32),now=1700000000000;
 const original={subtotal:10000,discount:0,total:10000};
 const changed={subtotal:11000,discount:1000,total:10000};
 const token=issueCheckoutQuoteToken(secret,checkoutQuoteFingerprint(original),now);
 assert.equal(verifyCheckoutQuoteToken(secret,checkoutQuoteFingerprint(changed),token.quoteToken,now),false);
});
