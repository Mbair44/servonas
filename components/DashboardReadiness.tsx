import {ContextHelp} from "./ContextHelp";
import React from "react";
import Link from "next/link";
import type {ReadinessTask,loadStarterUsage} from "@/lib/pricing/dashboardReadiness";
import {usageNotice} from "@/lib/pricing/dashboardReadiness";
type Usage=NonNullable<Awaited<ReturnType<typeof loadStarterUsage>>>;
export function DashboardReadiness({slug,tasks,dismissed,usage,hasSetup,paidPlan,dismissAction}:{slug:string;tasks:ReadinessTask[];dismissed:boolean;usage:Usage|null;hasSetup:boolean;dismissAction:(dismissed:boolean)=>void|Promise<void>;paidPlan?:"growth"|"scale"|null}){
 const active=tasks.filter(t=>!t.deferred),complete=active.filter(t=>t.complete===true).length;
 const date=(v:string)=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(v));
 const notice=usage?usageNotice(usage.consumed):null;
 return <div className="dashboard-readiness">
  {hasSetup&&(!dismissed?<section className="workspace-panel readiness-card"><header><div><span className="payment-eyebrow">Optional setup</span><h2>Your setup checklist</h2></div>
   {hasSetup&&<form action={dismissAction.bind(null,true)}><button className="text-button">Dismiss checklist</button></form>}</header>
   <p>Suggestions based on your goals. You can use your dashboard at any time.</p>
   {tasks.length?<><p>{complete} of {active.length} active suggestions complete</p><ul>{tasks.map(t=><li key={t.id}>
    <span><strong>{t.label}</strong><small>{t.complete===true?"Complete":t.deferred?"Skipped for now":t.complete===null?"Status unavailable":"Suggested"}</small></span>
    <Link href={t.href}>{t.deferred?"Review":"Open"}</Link>
   </li>)}</ul></>:<p>Choose goals to see personalized suggestions. <Link href={`/app/${encodeURIComponent(slug)}/setup`}>Personalize setup</Link></p>}
   <Link href={`/app/${encodeURIComponent(slug)}/setup?goals=1`}>Change business goals</Link>
  </section>:<section className="workspace-panel readiness-card"><p>Setup checklist dismissed.</p>
   <form action={dismissAction.bind(null,false)}><button className="text-button">Resume checklist</button></form></section>)}
  {paidPlan&&<section className="workspace-panel readiness-card"><h2>{paidPlan==="growth"?"Growth · $50/month":"Scale · $150/month"}</h2><p>Subscription active</p>
   <Link href={`/app/${encodeURIComponent(slug)}/settings#servonas-subscription`}>Manage subscription</Link></section>}
  {usage&&<section className="workspace-panel readiness-card"><header><div><span className="payment-eyebrow">Starter · $0/month</span><h2>Manual booking allowance</h2></div></header>
   <p><strong>{usage.consumed} of {usage.limit}</strong> bookings created this cycle · {usage.remaining} available</p>
   <progress className="fee-progress" value={usage.consumed} max={usage.limit} aria-label="Manual bookings used"/>
   <p>{date(usage.start)} – {date(usage.end)} UTC · Next reset {date(usage.end)}</p>
   {usage.reserved>0&&<small>{usage.reserved} booking request(s) pending.</small>}
   {notice&&<div className="usage-notice" role="status">{notice.message}<ContextHelp topic="allowance" slug={slug}/></div>}
   <Link className={notice?.level==="reached"?"sv-button":undefined} href={`/app/${encodeURIComponent(slug)}/setup/subscription`}>{notice?.level==="reached"?"Upgrade to Growth":"Compare Growth and Scale"}</Link>
  </section>}
  <Link href={`/app/${encodeURIComponent(slug)}/setup/payments/fees`}>Payment fees and transactions</Link>
 </div>;
}
