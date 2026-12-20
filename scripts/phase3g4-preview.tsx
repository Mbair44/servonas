// Fixture-only rendering. No authentication, database or Stripe connection.
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {PaymentSetupPanel} from "../components/PaymentSetupPanel";
import {paymentSetupStatus} from "../lib/turnkeyStripeConnect";
const states:Record<string,Parameters<typeof paymentSetupStatus>[0]>={
 start:null,
 verify:{provider_account_id:"acct_fixture",requirements_currently_due:["verification"]},
 ready:{provider_account_id:"acct_fixture",charges_enabled:true,payouts_enabled:true,capabilities:{card_payments:"active"}},
};
createServer(async(req,res)=>{
 const path=new URL(req.url??"/","http://127.0.0.1:4196").pathname;
 if(path==="/style.css"){res.writeHead(200,{"content-type":"text/css"});res.end(await readFile("app/globals.css"));return;}
 const key=path.slice(1);
 if(!(key in states)){res.writeHead(404);res.end();return;}
 const html=renderToStaticMarkup(<main className="payment-setup-shell"><a href="#">← Back to setup</a>
  <PaymentSetupPanel status={paymentSetupStatus(states[key])} connect={async()=>{}} view={async()=>{}} refresh={async()=>{}}/></main>);
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body>'+html+'</body></html>');
}).listen(4196,"127.0.0.1",()=>console.log("Fixture preview ready"));
