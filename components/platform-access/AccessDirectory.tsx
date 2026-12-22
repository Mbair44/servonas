import Link from "next/link";
import {type AccessRow,label,date,money} from "./types";
import styles from "./access.module.css";
export function AccessDirectory({rows,query,filter,offset}:{rows:AccessRow[];query:string;filter:string;offset:number}){
 const filters=["starter","growth","scale","trialing","paid","past_due","canceled","complimentary","suspended","legacy","internal_test"];
 const next=new URLSearchParams({q:query,filter,offset:String(offset+100)});
 return <section className={styles.panel}><h2>Customer directory</h2><p>Effective access and purchased subscriptions are shown separately.</p>
 <form className={styles.filters}><input name="q" defaultValue={query} placeholder="Search business or owner"/><select name="filter" defaultValue={filter}><option value="">All customers</option>{filters.map(f=><option value={f} key={f}>{label(f)}</option>)}</select><button className="sv-button">Search</button></form>
 <div className={styles.cards}>{rows.map(r=><article className={styles.card} key={r.id}><span className={styles.badge}>{r.access.suspended?"Suspended":r.access.complimentary?"Complimentary · "+label(r.access.plan):label(r.access.plan)}</span>
 <strong>{r.name}</strong><small>{r.owner} · {r.email}</small><small>Registered {date(r.createdAt)} · {label(r.designation)}</small>
 <span>Purchased: {label(r.purchasedPlan)} · {label(r.subscriptionStatus)}</span>
 <small>Contracted monthly {money(r.contractedMonthlyCents)} · observed collections {money(r.observedCollectedCents)}</small>
 <small>Trial ends {date(r.trialEndsAt)} · renewal {date(r.renewalAt)}</small>
 <small>Manual bookings {r.manualUsed} · Stripe Connect {r.stripeConnectReady?"ready":"not ready"} · Communications {r.communicationsEnabled&&r.communicationsReady?"ready":"not ready"}</small>
 <Link href={"/app/admin/businesses/"+r.id}>Manage business</Link></article>)}</div>
 {!rows.length&&<p>No matching customers.</p>}{rows.length===100&&<Link href={"?"+next.toString()}>Next page</Link>}{offset>0&&<Link href={"?"+new URLSearchParams({q:query,filter,offset:String(Math.max(0,offset-100))})}>Previous page</Link>}
 <p className={styles.muted}>Observed collections include verified invoices recorded since this feature was enabled. They are gross payments, before refunds.</p></section>;
}
