import type { SupabaseClient } from "@supabase/supabase-js";
import { canManageCustomers } from "@/lib/access";
import { acquisitionDateRange } from "@/lib/acquisitionReporting";
import { dateInTimeZone } from "@/lib/bookingTime";
import { aggregateRecordedUpsells, rentalPerformanceReport, type RecordedUpsell, type RentalReportBooking } from "./rentalPerformance";

export type RentalReportQuery={range?:string;from?:string;to?:string;reportProduct?:string;reportCategory?:string;reportBase?:string;reportAttachment?:string};

export function rentalReportWindow(query: RentalReportQuery, timeZone: string, now = new Date()) {
 const valid = (date?: string) => Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date);
 const custom = valid(query.from)&&valid(query.to)&&query.from!<=query.to!;
 const range = query.range==="all_time" ? "all_time" : custom&&(!query.range||query.range==="custom") ? "custom" :
  ["today","last_7_days","last_30_days","last_90_days"].includes(query.range??"") ? query.range! : "last_30_days";
 if(range==="all_time")return {range,from:null,to:null,fromDate:"",toDate:""};
 const dates=acquisitionDateRange(range,custom?query.from:undefined,custom?query.to:undefined,now,timeZone);
 return {range,...dates,fromDate:dateInTimeZone(new Date(dates.from),timeZone),
  toDate:custom?query.to!:dateInTimeZone(now,timeZone)};
}

async function rows<T>(db:SupabaseClient,name:string,args:{p_business_id:string;p_from:string|null;p_to:string|null},order:string){
 const pageSize=200;
 const result:T[]=[];
 for(let offset=0;;offset+=pageSize){
  const {data,error}=await db.rpc(name,args).order(order).range(offset,offset+pageSize-1);
  if(error||!Array.isArray(data))return null;
  result.push(...data as T[]);
  if(data.length<pageSize)return result;
 }
}

export async function loadRentalPerformance(db:SupabaseClient,businessId:string,role:string,timeZone:string,query:RentalReportQuery, includeUpsells:boolean) {
 if(!canManageCustomers(role))return null;
 const window=rentalReportWindow(query,timeZone);
 const args={p_business_id:businessId,p_from:window.from,p_to:window.to};
 const [bookings,upsells]=await Promise.all([
  rows<{payload:RentalReportBooking}>(db,"rental_performance_booking_rows",args,"booking_id"),
  includeUpsells ? rows<RecordedUpsell>(db,"rental_performance_upsell_rows",
   {...args,p_from:args.p_from??"1900-01-01T00:00:00Z",p_to:args.p_to??new Date().toISOString()},"offer") : null,
 ]);
 if(!bookings)return null;
 const comparison=query.reportBase&&query.reportAttachment?{base:query.reportBase,attachment:query.reportAttachment}:undefined;
 const report=rentalPerformanceReport(bookings.map(row=>row.payload),comparison,{product:query.reportProduct,category:query.reportCategory});
 return {report,window,upsells:upsells&&aggregateRecordedUpsells(upsells)};
}
