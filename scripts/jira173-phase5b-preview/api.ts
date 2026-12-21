import type {BookingListFilters,BookingListItem} from "../../packages/shared/src/mobile-api/bookingList";
const example:BookingListItem[]=[
  {id:"1",number:1042,jobId:null,jobNumber:null,customer:"Morgan Family",status:"confirmed",startsAt:"2026-12-22T18:00:00Z",endsAt:"2026-12-22T23:00:00Z",product:"Castle Bounce House",additionalProducts:1,payment:"partially_paid",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-12-22T16:00:00Z",endsAt:"2026-12-22T18:00:00Z",employees:["Alex R."]},
    {type:"pickup",status:"scheduled",startsAt:"2026-12-23T01:00:00Z",endsAt:"2026-12-23T03:00:00Z",employees:[]}]},
  {id:"2",number:1043,jobId:null,jobNumber:null,customer:"Desert School Fair",status:"pending_payment",startsAt:"2026-12-23T19:00:00Z",endsAt:"2026-12-24T22:00:00Z",product:"Water Slide",additionalProducts:2,payment:"pending",operations:[
    {type:"delivery",status:"scheduled",startsAt:"2026-12-23T17:00:00Z",endsAt:"2026-12-23T19:00:00Z",employees:[]},
    {type:"pickup",status:"scheduled",startsAt:"2026-12-24T22:00:00Z",endsAt:null,employees:["Sam K."]}]},
];
export async function mobileBookingList(_id:string,filters:BookingListFilters){
  const items=example.filter(x=>(!filters.q||[x.customer,x.product,String(x.number)].some(v=>v?.toLowerCase().includes(filters.q.toLowerCase())))&&(!filters.status||x.status===filters.status));
  return {timezone:"America/Phoenix",financialAccess:true,items,nextCursor:null};
}
export async function mobileAssignableEmployees(){return {employees:[{id:"a",displayName:"Alex R."},{id:"b",displayName:"Sam K."}]};}
