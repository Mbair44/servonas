"use client";
import {useState} from "react";
import {managePlatformAccess} from "@/app/app/admin/businesses/access-actions";
import {type AccessRow,overrideKeys,label,date} from "./types";
import styles from "./access.module.css";

export function AccessControls({row}:{row:AccessRow}){
 const [action,setAction]=useState("grant"),[plan,setPlan]=useState("growth");
 const impact:Record<string,string>={
  grant:`Grant ${label(plan)} access without changing billing. Suspension and security restrictions still apply.`,
  extend:"Extend the existing complimentary grant. Billing is unchanged.",
  revoke:`Remove complimentary access and return to ${label(row.underlyingPlan)} if not suspended.`,
  suspend:"Block workspace access, including published public website and booking access. Billing is unchanged.",
  restore:`Remove the administrative suspension. Effective access will resolve to ${label(row.control.grant_plan||row.underlyingPlan)} subject to security restrictions.`,
  overrides:"Replace individual capability overrides. Role, consent, provider readiness and safety checks remain in force."
 };
 return <section className={styles.panel}><h2>Manage access</h2><p>Changes affect access only. Stripe billing is managed separately.</p>
 <form action={managePlatformAccess} className={styles.form}>
 <input type="hidden" name="businessId" value={row.id}/><input type="hidden" name="version" value={row.version}/>
 <label>Action<select name="action" value={action} onChange={e=>setAction(e.target.value)}>
 {["grant","extend","revoke","suspend","restore","overrides"].map(a=><option key={a} value={a}>{label(a)}</option>)}</select></label>
 {action==="grant"&&<label>Complimentary tier<select name="plan" value={plan} onChange={e=>setPlan(e.target.value)}><option value="growth">Growth</option><option value="scale">Scale</option></select></label>}
 {(action==="grant"||action==="extend")&&<label>{action==="extend"?"New expiration (UTC)":"Expiration (UTC, optional)"}<input type="date" name="endsAt" required={action==="extend"}/></label>}
 {action==="overrides"&&<div className={styles.matrix}>{overrideKeys.map(k=><label key={k}>{label(k)}<select name={"override_"+k} defaultValue={row.control.capability_overrides?.[k]===true?"allow":row.control.capability_overrides?.[k]===false?"deny":"inherit"}><option value="inherit">Inherit</option><option value="allow">Allow</option><option value="deny">Deny</option></select></label>)}</div>}
 <div className={styles.impact} role="status"><strong>Access impact</strong><p>{impact[action]}</p>{row.access.suspended&&<small>Workspace is currently suspended.</small>}{action==="revoke"&&row.access.grant_ends_at&&<small>Current grant ends {date(row.access.grant_ends_at)}.</small>}</div>
 <label>Reason<textarea name="reason" minLength={5} maxLength={1000} required placeholder="Explain why this change is needed"/></label>
 <label>Type CONFIRM to authorize<input name="confirmation" pattern="CONFIRM" required autoComplete="off"/></label>
 <button className="sv-button" type="submit">Confirm access change</button>
 </form></section>;
}
