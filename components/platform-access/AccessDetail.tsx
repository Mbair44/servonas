import {entitlementCatalog,capabilityCodes,isEntitlementCode} from "@/lib/entitlements/catalog";
import {AccessControls} from "./AccessControls";
import {type AccessRow,type AccessHistory,label,date,money} from "./types";
import styles from "./access.module.css";
export function AccessDetail({row:r,history:h}:{row:AccessRow;history:AccessHistory}){
 const plan=r.access.plan&&isEntitlementCode(r.access.plan)?entitlementCatalog[r.access.plan]:null;
 return <>
 <section className={styles.panel}><h2>Subscription and access</h2><div className={styles.stats}>
 {[["Effective plan",r.access.suspended?"Suspended":label(r.access.plan)],["Purchased plan",label(r.purchasedPlan)],["Billing status",label(r.subscriptionStatus)],["Complimentary",r.access.complimentary?(r.access.grant_ends_at?date(r.access.grant_ends_at):"Active · No expiration"):"No"],["Contracted monthly",money(r.contractedMonthlyCents)],["Observed collected",money(r.observedCollectedCents)],["Trial ends",date(r.trialEndsAt)],["Next renewal",date(r.renewalAt)],["Manual bookings",r.manualUsed+(r.access.plan==="starter"?" / 10":"")],["Stripe Connect",r.stripeConnectReady?"Ready":"Not ready"],["Communications",r.communicationsEnabled&&r.communicationsReady?"Ready":"Not ready"]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}
 </div><p>Stripe customer {r.stripeCustomer||"—"} · subscription {r.stripeSubscription||"—"}</p><p>Underlying access: {label(r.underlyingPlan)}. Billing and complimentary access are independent.</p></section>
 <AccessControls row={r}/>
 <section className={styles.panel}><h2>Effective feature matrix</h2><div className={styles.matrix}>
 {capabilityCodes.map(k=>{const override=r.access.overrides?.[k],allowed=!r.access.suspended&&!!plan&&(override??plan.capabilities.includes(k));return <div className={styles.history} key={k}><strong>{label(k)}</strong> · {allowed?"Included":"Restricted"}{override!==undefined?" · Override":""}</div>})}
 </div><p>Provider readiness, consent, role and operational safety remain independently enforced.</p></section>
 <section className={styles.panel}><h2>Entitlement history</h2>{h.administration.map(a=><article key={a.id} className={styles.history}><strong>{label(a.action)} · {date(a.occurred_at)}</strong><p>{a.reason} · Actor {a.actor_id}</p><details><summary>Previous and new state</summary><pre>{JSON.stringify({previous:a.previous_state,current:a.new_state},null,2)}</pre></details></article>)}
 {h.entitlements.map((a,i)=><div className={styles.history} key={i}>{date(a.occurred_at)} · {label(a.event_type)} · {label(a.entitlement_key)} · {label(a.status)}</div>)}
 {!h.administration.length&&!h.entitlements.length&&<p>No access events recorded.</p>}
 <h3>Observed paid invoices</h3>{h.collections.map(a=><div className={styles.history} key={a.stripe_invoice_id}>{date(a.paid_at)} · {money(a.amount_cents)} · {a.stripe_invoice_id}</div>)}{!h.collections.length&&<p>No observed invoices. Historical collections may be incomplete.</p>}</section>
 </>;
}
