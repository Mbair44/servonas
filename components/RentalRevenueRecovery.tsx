import {rentalRecovery,type RecoveryRow} from "@/lib/rentalRecovery";
import {formatCents} from "@/lib/financial/priceBook";

export function RentalRevenueRecovery({item,row,available}:{item:{purchase_cost_cents:number|null;stock_quantity:number;daily_price_cents:number};row?:RecoveryRow;available:boolean}){
 const stock=item.stock_quantity,cost=item.purchase_cost_cents;
 const direct=Number(row?.direct_cents??0),packages=Number(row?.package_cents??0);
 const recovery=rentalRecovery(cost,direct+packages,stock*item.daily_price_cents);
 const money=(value:number|null)=>value==null?"Unavailable":formatCents(Math.round(value));
 const metrics=[
  ["Acquisition cost per unit",money(cost==null||!stock?null:cost/stock)],
  ["Stock quantity",stock],["Total acquisition cost",money(cost)],
  ["Current rental price per unit",money(item.daily_price_cents)],
  ["Full stock rental value",money(stock*item.daily_price_cents)],
  ...(available?[
   ["Completed rentals",Number(row?.bookings??0)],["Units rented on completed bookings",Number(row?.units??0)],
   ["Booked rental value",money(Number(row?.booked_cents??0))],["Collected direct revenue",money(direct)],
   ["Collected package revenue",money(packages)],["Total attributable collections",money(direct+packages)],
   ["Recovered investment amount",money(cost==null?null:Math.min(cost,direct+packages))],
   ["Acquisition cost remaining",money(recovery.remaining)],
   ["Recovery percentage",recovery.percent==null?"Unavailable":`${recovery.percent.toFixed(1)}%`],
   ["Estimated full-stock cycles remaining",recovery.cycles??"Unavailable"],
  ]:[]),
 ];
 return <section className="rental-performance"><header><strong>Gross rental revenue &amp; investment recovery</strong></header>
 <div className="rental-performance-metrics">{metrics.map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
 <p>{available?"Recovery compares attributed collections with current acquisition cost. Cycle estimates use the current unit price at full stock. Operating expenses are reported separately.":"Collected revenue reporting is unavailable."}</p></section>;
}
