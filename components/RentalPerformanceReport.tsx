import { formatCents } from "@/lib/financial/priceBook";
import type { loadRentalPerformance, RentalReportQuery } from "@/lib/rentalPerformanceServer";
import { RentalRevenueRecovery } from "./RentalRevenueRecovery";

type Result = NonNullable<Awaited<ReturnType<typeof loadRentalPerformance>>>;
type Row = Result["report"]["products"][number];
const money=(cents:number)=>formatCents(cents);
const rate=(value:number|null)=>value===null?"Unavailable":`${(100*value).toFixed(1)}%`;

function RevenueTable({ rows }: { rows: Row[] }) {
 if(!rows.length)return <p>No qualifying bookings for this selection.</p>;
 return <div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left",borderSpacing:"12px 6px"}}>
  <thead><tr>{["Rental","Bookings","Units","Discounts","Booked","Refunds","Net booked","Average per booking","Collected"].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
  <tbody>{[...rows].sort((a,b)=>b.net-a.net||a.name.localeCompare(b.name)).map(row=><tr key={row.id}>
   <th scope="row">{row.name}</th><td>{row.bookings}</td><td>{row.units}</td><td>{money(row.discounts)}</td>
   <td>{money(row.booked)}</td><td>{money(row.refunds)}</td><td>{money(row.net)}</td>
   <td>{money(Math.round(row.booked/row.bookings))}</td><td>{money(row.collected)}</td>
  </tr>)}</tbody>
 </table></div>;
}

export function RentalPerformanceReport({ result, query, inventory }: {
 result: Result|null; query:RentalReportQuery;
 inventory:{id:string;name:string;purchase_cost_cents:number|null;stock_quantity:number;daily_price_cents:number}[];
}) {
 const categories=result?.report.categoryOptions??[];
 const options=(selected:string|undefined,values:string[])=>[...new Set([...values,...(selected?[selected]:[])])];
 const data=result?.report;
 const dateRange=result?.window.range??"last_30_days";
 return <section className="workspace-panel rental-performance">
  <h2>Rental performance</h2>
  <form className="rental-admin-sort" method="get">
   <input type="hidden" name="tab" value="performance"/>
   <label>Date range<select name="range" defaultValue={dateRange}>
    <option value="today">Today</option><option value="last_7_days">Last 7 days</option>
    <option value="last_30_days">Last 30 days</option><option value="last_90_days">Last 90 days</option>
    <option value="all_time">All time</option><option value="custom">Custom dates</option>
   </select></label>
   <label>From<input type="date" name="from" defaultValue={dateRange==="custom"?result?.window.fromDate:undefined}/></label>
   <label>Through<input type="date" name="to" defaultValue={dateRange==="custom"?result?.window.toDate:undefined}/></label>
   <label>Individual product<select name="reportProduct" defaultValue={query.reportProduct??""}>
    <option value="">All products</option>{(data?.productOptions??[]).map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select></label>
   <label>Individual category<select name="reportCategory" defaultValue={query.reportCategory??""}>
    <option value="">All categories</option>{options(query.reportCategory,categories).map(category=><option key={category}>{category}</option>)}
   </select></label>
   <label>Attachment base<select name="reportBase" defaultValue={query.reportBase??""}>
    <option value="">Choose category</option>{options(query.reportBase,categories).map(category=><option key={category}>{category}</option>)}
   </select></label>
   <label>Attached category<select name="reportAttachment" defaultValue={query.reportAttachment??""}>
    <option value="">Choose category</option>{options(query.reportAttachment,categories).map(category=><option key={category}>{category}</option>)}
   </select></label>
   <button className="sv-button">Apply filters</button>
  </form>
  {!data?<p>Rental reporting is unavailable.</p>:<>
   <p>Bookings are grouped by creation date in the business time zone. Booked amounts are after discounts and before refunds. Collections are attributed payments to date for those bookings. Amounts are before applicable tax unless labeled as an accepted charge.</p>
   <dl>
    <div><dt>Booked physical rental revenue</dt><dd>{money(data.totals.rental)}</dd></div>
    <div><dt>Attributed rental refunds</dt><dd>{money(data.totals.refunds)}</dd></div>
    <div><dt>Net booked physical rental revenue</dt><dd>{money(data.totals.rental-data.totals.refunds)}</dd></div>
    <div><dt>Attributed rental collections to date</dt><dd>{money(data.totals.collections)}</dd></div>
    <div><dt>Booked delivery</dt><dd>{money(data.totals.delivery)}</dd></div>
   </dl>
   {!!data.incomplete&&<p>Rental allocation details unavailable for {data.incomplete} bookings. Their rental amounts are excluded.</p>}
   {!!data.inferredCategories&&<p>{data.inferredCategories} historical bookings use current categories where a category snapshot was unavailable.</p>}
   <h3>Individual product performance</h3><RevenueTable rows={data.products}/>
   <h3>Package performance</h3><RevenueTable rows={data.packages}/>
   <details><summary>Category performance and component attribution</summary>
    <p>These are alternate views of the same rental revenue. Component attribution includes both package shares and individual products.</p>
    <h4>Rental category</h4><RevenueTable rows={data.categories}/>
    <h4>Rental products including package components</h4><RevenueTable rows={data.components}/>
   </details>
   <h3>Setup and teardown</h3>
   <dl>
    <div><dt>Booked setup charges at accepted prices</dt><dd>{money(data.setup.revenue)}</dd></div>
    <div><dt>Purchased bookings</dt><dd>{data.setup.purchased}</dd></div>
    <div><dt>Complimentary purchases</dt><dd>{data.setup.complimentary}</dd></div>
    <div><dt>Explicit eligible declines</dt><dd>{data.setup.declined}</dd></div>
    <div><dt>Purchase rate for known eligible offers</dt><dd>{rate(data.setup.conversion)}</dd></div>
    <div><dt>Average charge per purchase</dt><dd>{money(data.setup.average)}</dd></div>
   </dl>
   <h3>Complementary rental attachment</h3>
   {query.reportBase&&query.reportAttachment&&query.reportBase!==query.reportAttachment
    ?<p>{data.attachment.attached} of {data.attachment.eligible} {query.reportBase} bookings included {query.reportAttachment} ({rate(data.attachment.eligible?data.attachment.attached/data.attachment.eligible:null)}).</p>
    :<p>Choose two different categories to compare.</p>}
   <h3>Smart Upsell offers</h3>
   {result.upsells?<><p>Offer views and checkout starts use their first recorded timestamp. Accepted revenue and completed-job bookings use the applied amendment date.</p>
    <dl><div><dt>Unique offer views</dt><dd>{result.upsells.views}</dd></div>
     <div><dt>Unique offer checkout starts</dt><dd>{result.upsells.selections}</dd></div>
     <div><dt>Completed bookings with attributed offers</dt><dd>{result.upsells.completedBookings}</dd></div>
     <div><dt>Attributed booked rental revenue</dt><dd>{money(result.upsells.revenue)}</dd></div></dl>
   </>:<p>Recorded offer reporting is unavailable.</p>}
   <p>Inline recommendation impressions, selections, removals, and package recommendation conversion are unavailable because no durable recommendation-to-booking link is recorded.</p>
   <details><summary>Physical equipment recovery for the selected bookings</summary>
    <p>These collections cover only the selected booking dates. Use All time to compare lifetime collections with equipment acquisition costs.</p>
    {data.recovery.map(row=>{
     const item=inventory.find(item=>item.id===row.item_id);
     return item?<div key={row.item_id}><h4>{item.name}</h4><RentalRevenueRecovery item={item} row={row} available/></div>:null;
    })}
   </details>
  </>}
 </section>;
}
