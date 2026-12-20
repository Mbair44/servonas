// Fixture-only visual review. No authentication, database or Stripe requests.
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {DashboardReadiness} from "../components/DashboardReadiness";
import {SubscriptionOptions} from "../components/SubscriptionOptions";
import {readinessTasks} from "../lib/pricing/dashboardReadiness";
const tasks=readinessTasks("sunshine",{goals:["inventory","bookings","website","payments"],task_states:{website:"deferred"}},
 {business:true,inventory:false,bookings:false,website:false,payments:false});
const noop=async()=>{};
function dashboard(n:number,paid=false){
 return <main className="payment-setup-shell"><p className="payment-eyebrow">Workspace dashboard</p><h1>Sunshine Event Rentals</h1>
  <DashboardReadiness slug="sunshine" hasSetup tasks={tasks} dismissed={false} dismissAction={noop}
   paidPlan={paid?"growth":null} usage={paid?null:{start:"2026-12-01T00:00:00Z",end:"2027-01-01T00:00:00Z",consumed:n,reserved:0,remaining:Math.max(0,10-n),limit:10}}/>
 </main>;
}
const states:Record<string,React.ReactElement>={
 zero:dashboard(0),eight:dashboard(8),nine:dashboard(9),ten:dashboard(10),upgraded:dashboard(0,true),
 plans:<main className="payment-setup-shell"><SubscriptionOptions slug="sunshine" source="settings" plan="growth" trialDays={30} available canceled={false} action={noop}/></main>,
 checkout:<main className="payment-setup-shell"><SubscriptionOptions slug="sunshine" source="settings" plan="scale" trialDays={30} available canceled={false} action={noop}/></main>,
};
createServer(async(req,res)=>{
 const path=new URL(req.url??"/","http://127.0.0.1:4198").pathname;
 if(path==="/style.css"){res.writeHead(200,{"content-type":"text/css"});res.end(await readFile("app/globals.css"));return;}
 const key=path.slice(1);if(!(key in states)){res.writeHead(404);res.end();return;}
 const html=renderToStaticMarkup(states[key]);
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body>'+html+'</body></html>');
}).listen(4198,"127.0.0.1",()=>console.log("Fixture preview ready"));
