import type {BookingListFilters,BookingListItem} from "../../packages/shared/src/mobile-api/bookingList";
const examples:BookingListItem[]=[
  {id:"a",number:1042,jobId:null,jobNumber:null,customer:"Morgan Family",status:"confirmed",startsAt:"2026-12-22T18:00:00Z",endsAt:"2026-12-23T06:00:00Z",product:"Castle Bounce House",additionalProducts:1,payment:"partially_paid",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-12-22T16:00:00Z",endsAt:"2026-12-22T18:00:00Z",employees:["Alex R."],employeeIds:["a"]},
    {type:"pickup",status:"scheduled",startsAt:"2026-12-23T01:00:00Z",endsAt:"2026-12-23T03:00:00Z",employees:[],employeeIds:[]}]},
  {id:"b",number:1043,jobId:null,jobNumber:null,customer:"Desert School Fair",status:"confirmed",startsAt:"2026-12-22T19:00:00Z",endsAt:"2026-12-25T22:00:00Z",product:"Water Slide",additionalProducts:2,payment:"paid",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-12-22T17:00:00Z",endsAt:"2026-12-22T19:00:00Z",employees:[],employeeIds:[]},
    {type:"pickup",status:"scheduled",startsAt:"2026-12-25T22:00:00Z",endsAt:null,employees:["Sam K."],employeeIds:["b"]}]},
  {id:"c",number:1044,jobId:null,jobNumber:null,customer:"Canyon Community Center",status:"pending_payment",startsAt:"2026-12-24T18:00:00Z",endsAt:"2026-12-24T23:00:00Z",product:"Obstacle Course",additionalProducts:0,payment:"pending",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-12-24T16:00:00Z",endsAt:null,employees:["Sam K."],employeeIds:["b"]}]},
  {id:"d",number:1045,jobId:null,jobNumber:null,customer:"Holiday Market",status:"confirmed",startsAt:"2026-12-29T18:00:00Z",endsAt:"2026-12-29T23:00:00Z",product:"Tent Package",additionalProducts:0,payment:"paid",operations:[]}
];
export async function mobileBookingList(_id:string,f:BookingListFilters){
  const date=(v:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Phoenix",year:"numeric",month:"2-digit",day:"2-digit"}).format(v?new Date(v):new Date());
  const items=examples.filter(x=>(!f.q||[x.customer,x.product,String(x.number)].some(v=>v?.toLowerCase().includes(f.q.toLowerCase())))&&(!f.status||x.status===f.status)&&
    (!f.calendarWindow||!!f.from&&!!f.to&&((date(x.startsAt)<=f.to&&date(x.endsAt??x.startsAt)>=f.from)||x.operations.some(o=>o.startsAt&&date(o.startsAt)>=f.from!&&date(o.startsAt)<=f.to!))));
  return {timezone:"America/Phoenix",financialAccess:true,items,nextCursor:null};
}
export async function mobileAssignableEmployees(){return {employees:[{id:"a",displayName:"Alex R."},{id:"b",displayName:"Sam K."}]};}
