import React from "react";
import Link from "next/link";
import {capabilityUpgrade} from "../packages/shared/src/capability-upgrade";

export function CapabilityUpgradeNotice({capability,slug}:{capability:string;slug:string}){
 const upgrade=capabilityUpgrade(capability);
 return <section aria-label="Plan access" style={{border:"1px solid #d9e3f0",borderRadius:16,padding:24,background:"#f6f9fd",maxWidth:620}}>
  <p style={{fontSize:12,fontWeight:700,letterSpacing:".08em",color:"#365b87",margin:0}}>PLAN ACCESS</p>
  <h2 style={{color:"#142641",margin:"10px 0"}}>{upgrade?.feature??"This feature"}</h2>
  <p style={{color:"#344764",lineHeight:1.5}}>{upgrade?.message??"Your current plan does not include this feature."} Existing records remain available.</p>
  <Link href={`/app/${encodeURIComponent(slug)}/settings#plan-access`} style={{display:"inline-block",background:"#1758b7",color:"white",padding:"10px 16px",borderRadius:8,textDecoration:"none",fontWeight:600}}>Review plans</Link>
 </section>;
}
