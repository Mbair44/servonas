// Local fixtures only. No Stripe or database requests.
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {PaymentSetupPanel} from "../components/PaymentSetupPanel";
import {FeeCyclePanel,TransactionFeePanel} from "../components/PaymentFeeDetails";
import {paymentSetupStatus} from "../lib/turnkeyStripeConnect";
import {chargeTransparency,feeCapProgress} from "../lib/pricing/paymentTransparency";
import type Stripe from "stripe";
const noop=async()=>{};
const states:Record<string,React.ReactElement>={
 start:<PaymentSetupPanel status={paymentSetupStatus(null)} connect={noop} view={noop} refresh={noop} collectionEnabled={true}/>,
 resume:<PaymentSetupPanel status={paymentSetupStatus({provider_account_id:"fixture",requirements_currently_due:["verification"]})} connect={noop} view={noop} refresh={noop} collectionEnabled={true}/>,
 ready:<PaymentSetupPanel status={paymentSetupStatus({provider_account_id:"fixture",charges_enabled:true,payouts_enabled:true})} connect={noop} view={noop} refresh={noop} collectionEnabled={true}/>,
 cap:<FeeCyclePanel cycle={{...feeCapProgress(8800,100),start:"2026-12-01T00:00:00Z",end:"2027-01-01T00:00:00Z",collecting:true}}/>,
 transaction:<TransactionFeePanel feePayer="connected account" adjustments={[{event_type:"refund_reversal",amount_cents:-60}]} detail={chargeTransparency({
  amount:10000,currency:"usd",status:"succeeded",amount_refunded:2000,application_fee_amount:300,
  application_fee:{amount:300,amount_refunded:60,currency:"usd"},
  balance_transaction:{net:9400,currency:"usd",status:"available",fee_details:[{type:"stripe_fee",amount:300},{type:"application_fee",amount:300}]}
 } as unknown as Stripe.Charge)}/>,
};
createServer(async(req,res)=>{
 const path=new URL(req.url??"/","http://127.0.0.1:4197").pathname;
 if(path==="/style.css"){res.writeHead(200,{"content-type":"text/css"});res.end(await readFile("app/globals.css"));return;}
 const key=path.slice(1);
 if(!(key in states)){res.writeHead(404);res.end();return;}
 const html=renderToStaticMarkup(<main className="payment-setup-shell"><a href="#">← Back to setup</a>{states[key]}</main>);
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body>'+html+'</body></html>');
}).listen(4197,"127.0.0.1",()=>console.log("Fixture preview ready"));
