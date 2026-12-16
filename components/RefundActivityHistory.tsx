import {formatCents} from "@/lib/financial/priceBook";
import type {RefundActivityItem} from "@/lib/financial/refundActivity";

export default function RefundActivityHistory({activity,currency,timezone}:{
 activity:RefundActivityItem[];currency:string;timezone:string;
}){
 return <section className="workspace-panel"><h2>Refund activity</h2>
 {activity.length?<ul className="refund-activity-list">{activity.map(item=><li key={item.key}>
  <strong>{item.label}</strong>{item.amount!==undefined&&<span>{formatCents(item.amount,currency)}</span>}
  <time dateTime={item.date}>{new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:timezone}).format(new Date(item.date))}</time>
  {item.reason&&<span>{item.reason}</span>}
  {item.actor&&<span>Actor {item.actor}</span>}
 </li>)}</ul>:<p>No refund records or review events recorded.</p>}
 </section>;
}
