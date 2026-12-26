import {createHash} from "node:crypto";
import {bookingListFiltersSchema,bookingListResponseSchema,type BookingListFilters,type BookingListItem} from "@servonas/shared";
import {addDays,dateInTimeZone,zonedDateTimeToUtc} from "@/lib/bookingTime";
import {MobileApiError,type MobileAuthorizationContext} from "@/lib/mobileApi";
import {mobileBusiness,requireOffice} from "@/lib/mobileReadModels";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import type {Workspace} from "@servonas/shared";

const invalid=()=>new MobileApiError("VALIDATION_FAILED","Invalid booking filters or cursor.",400);
export function parseBookingListFilters(params:URLSearchParams){
  const values=Object.fromEntries(params);
  if(values.calendarWindow!==undefined){
    if(!["true","false"].includes(values.calendarWindow))throw invalid();
    return parseBookingListFiltersWithBooleans(values);
  }
  return parseBookingListFiltersWithBooleans(values);
}
function parseBookingListFiltersWithBooleans(values:Record<string,string>){
  const parsed:Record<string,unknown>={...values};
  for(const key of ["calendarWindow","unassigned","includeTest","includeInactive","custodyOnly"]){
    if(values[key]===undefined)continue;
    if(!["true","false"].includes(values[key]))throw invalid();
    parsed[key]=values[key]==="true";
  }
  return parseFilters(parsed);
}
function parseFilters(values:unknown){
  const result=bookingListFiltersSchema.safeParse(values);
  if(!result.success)throw invalid();
  return result.data;
}
export function bookingRange(filters:BookingListFilters,timezone:string,now=new Date()){
  const today=dateInTimeZone(now,timezone);
  const midnight=(date:string)=>zonedDateTimeToUtc(date,"00:00",timezone).toISOString();
  if(filters.range==="today")return {start:midnight(today),end:midnight(addDays(today,1)),ascending:true};
  if(filters.range==="upcoming")return {start:midnight(today),end:null,ascending:true};
  if(filters.range==="past")return {start:null,end:midnight(today),ascending:false};
  if(filters.range==="custom")return {start:midnight(filters.from!),end:midnight(addDays(filters.to!,1)),ascending:true};
  return {start:null,end:null,ascending:true};
}
export function bookingCursorScope(filters:BookingListFilters,businessId:string,userId:string,financial:boolean,timezone:string){
  const {range,from,to,q,status,payment,employee,unassigned,operation,operationStatus,calendarWindow,includeTest,includeInactive,custodyOnly}=filters;
  const selection={range,from,to,q,status,payment,employee,unassigned,operation,operationStatus,calendarWindow,includeTest,includeInactive,custodyOnly};
  return createHash("sha256").update(JSON.stringify([businessId,userId,financial,timezone,selection])).digest("hex").slice(0,24);
}
export function encodeBookingCursor(startsAt:string,id:string,scope:string){
  return Buffer.from(JSON.stringify({startsAt,id,scope})).toString("base64url");
}
export function decodeBookingCursor(cursor:string,scope:string):{startsAt:string;id:string}{
  try{
    const value=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
    if(value.scope!==scope||typeof value.startsAt!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value.startsAt)||
      !Number.isFinite(Date.parse(value.startsAt))||typeof value.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id))throw invalid();
    return value;
  }catch{throw invalid();}
}
type ModernPosition={startsAt:string;id:string};
type LegacyPosition={date:string;time:string|null;id:string};
type PagePosition={modern:ModernPosition|null;legacy:LegacyPosition|null};
export function encodeBookingPageCursor(position:PagePosition,scope:string){
  return Buffer.from(JSON.stringify({...position,scope})).toString("base64url");
}
export function decodeBookingPageCursor(cursor:string,scope:string):PagePosition{
  try{
    const value=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
    if(value.scope!==scope||(!value.modern&&!value.legacy))throw invalid();
    if(value.modern)decodeBookingCursor(encodeBookingCursor(value.modern.startsAt,value.modern.id,scope),scope);
    if(value.legacy){
      const {date,time,id}=value.legacy;
      if(typeof date!=="string"||!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date+"T00:00:00Z").toISOString().slice(0,10)!==date||
        (time!==null&&(typeof time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?$/.test(time)))||
        typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw invalid();
    }
    return {modern:value.modern??null,legacy:value.legacy??null};
  }catch{throw invalid();}
}
function compareBookingStarts(a:string,b:string){
  const micros=(value:string)=>Number((value.match(/\.(\d+)/)?.[1]??"").padEnd(6,"0").slice(3,6));
  return Date.parse(a)-Date.parse(b)||micros(a)-micros(b);
}
function legacyStart(date:string,time:string|null,timezone:string){
  const clock=time??"00:00:00";
  const base=zonedDateTimeToUtc(date,clock.slice(0,5),timezone).getTime();
  const instant=new Date(base+Number(clock.slice(6,8)||0)*1000).toISOString();
  const fraction=(clock.split(".")[1]??"").padEnd(6,"0").slice(0,6);
  return instant.replace(/\.\d{3}Z$/,"."+fraction+"Z");
}
export function bookingPayment(row:any):"unpaid"|"pending"|"partially_paid"|"paid"|"refunded"|null{
  if(row.status==="refunded")return "refunded";
  if(row.amount_paid_cents==null)return row.status==="pending_payment"?"pending":null;
  if(Number(row.amount_paid_cents)>0)return row.balance_due_cents==null?null:Number(row.balance_due_cents)>0?"partially_paid":"paid";
  return row.status==="pending_payment"?"pending":"unpaid";
}
export function bookingSearchTerm(input:string){
  // PostgREST filter grammar reserves punctuation used to compose expressions.
  return input.replace(/[,%()*"\\]/g," ").trim().replace(/\s+/g," ");
}
const relation=(value:any)=>Array.isArray(value)?value[0]??null:value??null;
export function projectBookingListItem(row:any,financial:boolean,calendarWindow=false):BookingListItem{
  const customer=relation(row.customer),job=relation(row.job);
  const items=[...(row.items??[])].sort((a,b)=>String(a.created_at??"").localeCompare(String(b.created_at??""))||String(a.id).localeCompare(String(b.id)));
  const products=items.map(i=>i.item_name_snapshot||relation(i.inventory)?.name).filter(Boolean);
  const payment=financial?bookingPayment(row):null;
  return {id:row.id,number:Number(row.booking_number),jobId:job?row.job_id??null:null,jobNumber:job?Number(job.job_number):null,
    customer:(customer?.company_name||[customer?.first_name,customer?.last_name].filter(Boolean).join(" ")||null),
    status:row.status,startsAt:row.rental_starts_at,endsAt:row.rental_ends_at??null,
    product:products[0]??null,additionalProducts:Math.max(0,products.length-1),
    ...(payment?{payment}:{}),
    operations:(row.operations??[]).map((op:any)=>({type:op.operation_type,status:op.status,scheduleConfirmed:op.schedule_confirmed===true,startsAt:op.starts_at??null,endsAt:op.ends_at??null,
      employees:(op.assignments??[]).filter((a:any)=>a.is_active).map((a:any)=>relation(a.technician)?.display_name).filter(Boolean),
      ...(calendarWindow?{employeeIds:(op.assignments??[]).filter((a:any)=>a.is_active).map((a:any)=>a.technician_id).filter(Boolean)}:{})}))
      .sort((a:any,b:any)=>String(a.startsAt??"").localeCompare(String(b.startsAt??"")))};
}
export async function readMobileBookingList(context:MobileAuthorizationContext,workspace:Workspace,filters:BookingListFilters){
  requireOffice(workspace);
  const businessId=workspace.id,financial=["owner","admin","manager"].includes(workspace.membershipRole)&&workspace.availableCapabilities.includes("financial_dashboard");
  if(filters.payment&&!financial)throw new MobileApiError("FORBIDDEN","Financial access is required.",403);
  const business=await mobileBusiness(context,businessId),range=bookingRange(filters,business.timezone);
  const scope=bookingCursorScope(filters,businessId,context.user.id,financial,business.timezone);
  const cursor=filters.cursor&&!filters.custodyOnly?decodeBookingPageCursor(filters.cursor,scope):{modern:null,legacy:null};
  const search=bookingSearchTerm(filters.q);
  if(filters.q&&!search)throw invalid();
  const operationFilter=!!(filters.operation||filters.operationStatus||filters.employee||filters.unassigned);
  const columns=[
    "id,booking_number,status,rental_starts_at,rental_ends_at,job_id,event_start_time",
    "customer:customers!customer_id(first_name,last_name,company_name),job:jobs!job_id(job_number)",
    "items:booking_items!booking_id(id,created_at,rental_date,item_name_snapshot,inventory:inventory_items!inventory_item_id(name))",
    `operations:rental_operations!rental_operations_booking_tenant_fk(operation_type,status,starts_at,ends_at,schedule_confirmed,assignments:rental_operation_assignments!rental_operation_assignments_tenant_fk(is_active,${filters.calendarWindow?"technician_id,":""}technician:technician_profiles!rental_operation_assignments_technician_fk(display_name)))`,
    ...(filters.calendarWindow?["window_ops:rental_operations!rental_operations_booking_tenant_fk()"]:[]),
    ...(financial?["amount_paid_cents,balance_due_cents"]:[]),
    ...(search?["customer_match:customers!customer_id()","job_match:jobs!job_id()","inventory_match:booking_items!booking_id(inventory:inventory_items!inventory_item_id!inner())"]:[]),
    ...(operationFilter?["op_filter:rental_operations!rental_operations_booking_tenant_fk!inner(operation_type,status,assignments:rental_operation_assignments!rental_operation_assignments_tenant_fk())"]:[]),
  ].join(",");
  const custodyQuery=()=>{
    const db=getSupabaseAdmin();
    return db?.from("bookings").select("id,open_hold:rental_return_holds!rental_return_holds_booking_id_fkey!inner(booking_id),returned:rental_return_receipts!rental_return_receipts_booking_id_fkey(booking_id)")
      .eq("business_id",businessId).eq("open_hold.business_id",businessId).eq("returned.business_id",businessId)
      .eq("returned.outcome","returned").is("returned",null);
  };
  let hasOutstandingCustody:boolean|undefined;
  if(filters.range==="upcoming"&&!filters.calendarWindow&&!filters.cursor){
    const check=await custodyQuery()?.limit(1);
    if(check&&!check.error)hasOutstandingCustody=!!check.data?.length;
    else console.error("mobile_custody_summary_unavailable",{businessId,code:check?.error?.code});
  }
  if(filters.custodyOnly){
    // Return holds and receipts have no authenticated SELECT grant. Read only
    // their booking IDs after office authorization; details still use the
    // caller's RLS-bound client and the same explicit projection as the list.
    const position=filters.cursor?decodeBookingCursor(filters.cursor,scope):null;
    let holds=custodyQuery()?.order("id",{ascending:true}).limit(filters.limit+1);
    if(!holds)throw new MobileApiError("SERVICE_UNAVAILABLE","Custody review is unavailable.",503,true);
    if(position)holds=holds.gt("id",position.id);
    const found=await holds;
    if(found.error)throw new MobileApiError("SERVICE_UNAVAILABLE","Custody review is unavailable.",503,true);
    const ids=(found.data??[]).map((r:any)=>r.id as string),pageIds=ids.slice(0,filters.limit);
    if(!pageIds.length)return {timezone:business.timezone,financialAccess:financial,items:[],nextCursor:null};
    const details=await context.supabase.from(financial?"jira127_financial_bookings":"operational_bookings").select(columns).eq("business_id",businessId).in("id",pageIds)
      .eq("customer.business_id",businessId).eq("job.business_id",businessId).eq("items.inventory.business_id",businessId)
      .eq("operations.business_id",businessId).eq("operations.assignments.business_id",businessId).eq("operations.assignments.is_active",true);
    if(details.error||(details.data??[]).length!==pageIds.length)throw new MobileApiError("SERVICE_UNAVAILABLE","Custody review is unavailable.",503,true);
    const rows=new Map((details.data??[]).map((r:any)=>[r.id,r]));
    const items=pageIds.map((id:string)=>{
      const r:any=rows.get(id);
      const date=(r.items??[]).map((v:any)=>v.rental_date).filter(Boolean).sort()[0];
      const startsAt=r.rental_starts_at??(date?legacyStart(date,r.event_start_time??null,business.timezone):null);
      if(!startsAt)throw new MobileApiError("SERVICE_UNAVAILABLE","Custody booking date is unavailable.",503,true);
      return {...projectBookingListItem({...r,rental_starts_at:startsAt},financial),custodyException:true};
    });
    return bookingListResponseSchema.shape.data.parse({timezone:business.timezone,financialAccess:financial,items,
      nextCursor:ids.length>filters.limit?encodeBookingCursor("2000-01-01T00:00:00Z",pageIds[pageIds.length-1],scope):null});
  }
  // Embedded relations are filtered by tenant as well as by their parent FK.
  function buildQuery(legacy:boolean){
  let query:any=context.supabase.from(financial?"jira127_financial_bookings":"operational_bookings").select(columns).eq("business_id",businessId)
    .eq("customer.business_id",businessId).eq("job.business_id",businessId).eq("items.inventory.business_id",businessId)
    .eq("operations.business_id",businessId).eq("operations.assignments.business_id",businessId)
    .eq("operations.assignments.is_active",true);
  query=legacy?query.is("rental_starts_at",null):query.not("rental_starts_at","is",null);
  // Legacy rental dates live on booking_items. Keep the complete item
  // projection so the earliest date can be determined for multi-day rentals.
  if(!legacy&&filters.calendarWindow){
    query=query.eq("window_ops.business_id",businessId).gte("window_ops.starts_at",range.start).lt("window_ops.starts_at",range.end);
    query=query.or(`and(rental_starts_at.lt.${range.end},or(rental_ends_at.gt.${range.start},and(rental_ends_at.is.null,rental_starts_at.gte.${range.start}))),window_ops.not.is.null`);
  }else if(!legacy&&filters.range==="past"){
    query=query.or("rental_ends_at.lte."+range.end+",and(rental_ends_at.is.null,rental_starts_at.lt."+range.end+")");
  }else if(!legacy){
    if(range.start)query=query.or("rental_ends_at.gt."+range.start+",and(rental_ends_at.is.null,rental_starts_at.gte."+range.start+")");
    if(range.end)query=query.lt("rental_starts_at",range.end);
  }
  if(!filters.includeTest)query=query.or("is_test_booking.is.null,is_test_booking.eq.false");
  if(filters.status)query=query.eq("status",filters.status);
  else if(!filters.includeInactive)query=query.not("status","in","(expired,cancelled,completed,refunded)");
  if(filters.payment){
    switch(filters.payment){
      case "refunded":query=query.eq("status","refunded");break;
      case "pending":query=query.eq("status","pending_payment").or("amount_paid_cents.eq.0,amount_paid_cents.is.null");break;
      case "unpaid":query=query.neq("status","refunded").neq("status","pending_payment").eq("amount_paid_cents",0);break;
      case "partially_paid":query=query.neq("status","refunded").gt("amount_paid_cents",0).gt("balance_due_cents",0);break;
      case "paid":query=query.neq("status","refunded").gt("amount_paid_cents",0).lte("balance_due_cents",0);break;
    }
  }
  if(operationFilter){
    query=query.eq("op_filter.business_id",businessId).eq("op_filter.assignments.business_id",businessId)
      .eq("op_filter.assignments.is_active",true);
    if(filters.operation)query=query.eq("op_filter.operation_type",filters.operation);
    if(filters.operationStatus)query=query.eq("op_filter.status",filters.operationStatus);
    if(filters.employee)query=query.eq("op_filter.assignments.technician_id",filters.employee).not("op_filter.assignments","is",null);
    if(filters.unassigned)query=query.is("op_filter.assignments",null).not("op_filter.status","in","(completed,canceled)");
  }
  if(search){
    const pattern="%"+search.replaceAll("_","\\_")+"%";
    const quote=(value:string)=>'"'+value.replaceAll("\\","\\\\").replaceAll('"','\\"')+'"';
    const quoted=quote(pattern);
    const terms=search.split(" ");
    const namePair=terms.length===2?",and(first_name.ilike."+quote("%"+terms[0].replaceAll("_","\\_")+"%")+",last_name.ilike."+quote("%"+terms[1].replaceAll("_","\\_")+"%")+")":"";
    const digits=search.replace(/\D/g,"");
    const customerTerms=`first_name.ilike.${quoted},last_name.ilike.${quoted},company_name.ilike.${quoted},email.ilike.${quoted}${namePair}${digits.length>=4?`,phone_normalized.ilike.%${digits}%`:""}`;
    query=query.eq("customer_match.business_id",businessId).or(customerTerms,{referencedTable:"customer_match"})
      .eq("job_match.business_id",businessId).eq("inventory_match.inventory.business_id",businessId)
      .ilike("inventory_match.inventory.name",pattern);
    if(/^\d{1,15}$/.test(search))query=query.eq("job_match.job_number",search)
      .or(`booking_number.eq.${search},customer_match.not.is.null,job_match.not.is.null,inventory_match.not.is.null`);
    else query=query.or("customer_match.not.is.null,inventory_match.not.is.null");
  }
  if(!legacy&&cursor.modern){
    const op=range.ascending?"gt":"lt";
    query=query.or(`rental_starts_at.${op}.${cursor.modern.startsAt},and(rental_starts_at.eq.${cursor.modern.startsAt},id.${op}.${cursor.modern.id})`);
  }
  const ascending=range.ascending;
  // Legacy dates live on items. Scan by a unique key in bounded batches;
  // retain only the next page in rental-date order below.
  if(legacy)return query;
  return query.order("rental_starts_at",{ascending}).order("id",{ascending}).limit(filters.limit+1);
  }
  const modernResult=await buildQuery(false);
  function readFailure(error:any):never{
    console.error("mobile_booking_list_failed",{businessId,code:error?.code});
    throw new MobileApiError("SERVICE_UNAVAILABLE","Bookings are temporarily unavailable.",503,true);
  }
  if(modernResult.error)readFailure(modernResult.error);
  const modern=(modernResult.data??[]).map((row:any)=>({row,kind:"modern" as const,startsAt:row.rental_starts_at as string}));
  const startDate=range.start?dateInTimeZone(new Date(range.start),business.timezone):null;
  const endDate=range.end?dateInTimeZone(new Date(range.end),business.timezone):null;
  const legacyRow=(row:any)=>{
    const date=(row.items??[]).map((i:any)=>i.rental_date).filter((d:any)=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)).sort()[0] as string|undefined;
    if(!date)return [];
    const time=row.event_start_time??null,startsAt=legacyStart(date,time,business.timezone);
    const inDateRange=(!startDate||date>=startDate)&&(!endDate||date<endDate);
    const inOperationWindow=!!filters.calendarWindow&&!!range.start&&!!range.end&&
      (row.operations??[]).some((o:any)=>o.starts_at&&Date.parse(o.starts_at)>=Date.parse(range.start!)&&Date.parse(o.starts_at)<Date.parse(range.end!));
    if(!inDateRange&&!inOperationWindow)return [];
    if(cursor.legacy){
      const previous=legacyStart(cursor.legacy.date,cursor.legacy.time,business.timezone);
      const diff=compareBookingStarts(startsAt,previous)||String(row.id).localeCompare(cursor.legacy.id);
      if(range.ascending?diff<=0:diff>=0)return [];
    }
    return [{row,kind:"legacy" as const,startsAt,legacyDate:date}];
  };
  const compare=(a:{startsAt:string;row:any},b:{startsAt:string;row:any})=>{
    const diff=compareBookingStarts(a.startsAt,b.startsAt);
    return (range.ascending?1:-1)*(diff||String(a.row.id).localeCompare(String(b.row.id)));
  };
  let legacy:ReturnType<typeof legacyRow>=[],after:string|null=null;
  const batchSize=250;
  for(;;){
    let query=buildQuery(true);
    if(after)query=query.gt("id",after);
    const result=await query.order("id",{ascending:true}).limit(batchSize);
    if(result.error)readFailure(result.error);
    const rows=result.data??[];
    legacy=[...legacy,...rows.flatMap(legacyRow)].sort(compare).slice(0,filters.limit+1);
    if(rows.length<batchSize)break;
    const last=rows[rows.length-1]?.id;
    if(typeof last!=="string"||(after!==null&&last<=after))readFailure(null);
    after=last;
  }
  const ordered=[...modern,...legacy].sort((a,b)=>{
    const diff=compareBookingStarts(a.startsAt,b.startsAt);
    return (range.ascending?1:-1)*(diff||String(a.row.id).localeCompare(String(b.row.id)));
  });
  const page=ordered.slice(0,filters.limit),position:PagePosition={...cursor};
  for(const entry of page){
    if(entry.kind==="modern")position.modern={startsAt:entry.startsAt,id:entry.row.id};
    else position.legacy={date:entry.legacyDate,time:entry.row.event_start_time??null,id:entry.row.id};
  }
  return bookingListResponseSchema.shape.data.parse({timezone:business.timezone,financialAccess:financial,hasOutstandingCustody,
    items:page.map(({row,startsAt})=>projectBookingListItem({...row,rental_starts_at:startsAt},financial,!!filters.calendarWindow)),
    nextCursor:ordered.length>filters.limit?encodeBookingPageCursor(position,scope):null});
}
