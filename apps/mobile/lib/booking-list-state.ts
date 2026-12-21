import type {BookingListFilters} from "@servonas/shared";
export type BookingListViewState={filters:BookingListFilters;query:string;offset:number;view?:"list"|"calendar";calendarMode?:"month"|"day";selectedDate?:string;month?:string;timezone?:string};
export const defaultBookingFilters=():BookingListFilters=>({range:"upcoming",q:"",limit:25});
export const bookingListLabel=(value:string)=>value.replaceAll("_"," ").replace(/\b\w/g,letter=>letter.toUpperCase());
const states=new Map<string,BookingListViewState>();
export const bookingViewKey=(user:string,business:string,role:string)=>JSON.stringify([user,business,role]);
export function getBookingView(key:string):BookingListViewState{
  return states.get(key)??{filters:defaultBookingFilters(),query:"",offset:0};
}
export function saveBookingView(key:string,state:BookingListViewState){states.set(key,state);}
export function clearBookingViews(){states.clear();}
export function activeBookingFilters(filters:BookingListFilters){
  return Number(filters.range!=="upcoming")+Number(!!filters.status)+Number(!!filters.payment)+Number(!!filters.employee)+
    Number(!!filters.includeTest)+Number(!!filters.includeInactive)+Number(!!filters.unassigned)+Number(!!filters.operation)+Number(!!filters.operationStatus);
}
let lastZone="",dateFormatter:Intl.DateTimeFormat;
export function bookingLocalDate(value:string,timezone:string){
  if(lastZone!==timezone){dateFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"});lastZone=timezone;}
  const parts=dateFormatter.formatToParts(new Date(value));
  const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function bookingDateLabel(value:string,timezone:string){
  return new Intl.DateTimeFormat("en-US",{timeZone:timezone,weekday:"short",month:"short",day:"numeric",year:"numeric"}).format(new Date(value));
}
export function bookingWindowLabel(start:string|null,end:string|null,timezone:string){
  if(!start)return "Time not scheduled";
  const time=(v:string)=>new Intl.DateTimeFormat("en-US",{timeZone:timezone,hour:"numeric",minute:"2-digit"}).format(new Date(v));
  const day=(v:string)=>new Intl.DateTimeFormat("en-US",{timeZone:timezone,month:"short",day:"numeric"}).format(new Date(v));
  return [day(start),time(start),end?`${bookingLocalDate(start,timezone)!==bookingLocalDate(end,timezone)?day(end)+" ":""}${time(end)}`:null].filter(Boolean).join(" · ");
}

export function rentalPeriodLabel(start:string|null,end:string|null,zone:string){
  if(!start)return "Date unavailable";
  const clock=(v:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(v));
  if(end&&clock(start)==="00:00"&&clock(end)==="23:59"){
    const day=(v:string)=>new Intl.DateTimeFormat("en-US",{timeZone:zone,month:"short",day:"numeric"}).format(new Date(v));
    return `${day(start)}${bookingLocalDate(start,zone)!==bookingLocalDate(end,zone)?" – "+day(end):""} · All day`;
  }
  return bookingWindowLabel(start,end,zone);
}
