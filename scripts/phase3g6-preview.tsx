// Local fixture previews only. No email or payment provider calls.
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {reminderEmail} from "../lib/onboardingSupport/reminders";
import {helpArticles} from "../lib/onboardingSupport/help";
import {ContextHelp} from "../components/ContextHelp";
import {RecoveryGuidance} from "../components/RecoveryGuidance";
import {SubscriptionOptions} from "../components/SubscriptionOptions";
import {DashboardReadiness} from "../components/DashboardReadiness";
const mail=reminderEmail(["inventory","bookings"],"https://example.test/setup","https://example.test/unsubscribe");
const finalMail=reminderEmail(["inventory"],"https://example.test/setup","https://example.test/unsubscribe",4);
const states:Record<string,React.ReactNode>={
 email:<section className="setup-card"><p>Example email · Servonas</p><h1>{mail.subject}</h1><div dangerouslySetInnerHTML={{__html:mail.html}}/></section>,
 "email-final":<section className="setup-card"><p>Example email · Servonas</p><h1>{finalMail.subject}</h1><div dangerouslySetInnerHTML={{__html:finalMail.html}}/></section>,
 help:<section className="setup-card"><h1>Payment setup</h1><ContextHelp topic="payments" slug="sunshine"/><h2>{helpArticles.payments.title}</h2><ol>{helpArticles.payments.steps.map(s=><li key={s}>{s}</li>)}</ol><h2>Need more help?</h2><p>Prepare a support email with your reference.</p></section>,
 recovery:<section className="setup-card"><h1>Checkout interrupted</h1><RecoveryGuidance kind="subscription" topic="subscription" slug="sunshine" action="/help/billing" actionLabel="Review billing help"/></section>,
 plans:<main className="payment-setup-shell"><SubscriptionOptions slug="sunshine" source="settings" plan="growth" trialDays={30} available canceled={false} action={async()=>{}}/></main>,
 limit:<main className="payment-setup-shell"><h1>Sunshine Event Rentals</h1><DashboardReadiness slug="sunshine" hasSetup={false} tasks={[]} dismissed={false} dismissAction={async()=>{}} usage={{start:"2026-12-01T00:00:00Z",end:"2027-01-01T00:00:00Z",consumed:10,reserved:0,remaining:0,limit:10}}/></main>
};
createServer(async(req,res)=>{
 const path=new URL(req.url??"/","http://127.0.0.1:4199").pathname;
 if(path==="/style.css"){res.writeHead(200,{"content-type":"text/css"});res.end(await readFile("app/globals.css"));return;}
 const state=states[path.slice(1)];if(!state){res.writeHead(404);res.end();return;}
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});
 res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><main class="setup-shell">'+renderToStaticMarkup(state)+'</main></body></html>');
}).listen(4199,"127.0.0.1",()=>console.log("Fixture preview ready"));
