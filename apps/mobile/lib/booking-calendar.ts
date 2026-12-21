import type {BookingListFilters,BookingListItem} from "@servonas/shared";
import {bookingLocalDate} from "./booking-list-state";

const dayMs=86400000;
const dateValue=(date:string)=>Date.parse(date+"T00:00:00Z");
export const addCalendarDays=(date:string,days:number)=>new Date(dateValue(date)+days*dayMs).toISOString().slice(0,10);
export const calendarMonth=(date:string)=>date.slice(0,7)+"-01";
export function shiftCalendarMonth(date:string,months:number){
  const d=new Date(dateValue(calendarMonth(date)));d.setUTCMonth(d.getUTCMonth()+months);return d.toISOString().slice(0,10);
}
export function monthWindow(month:string){return {from:calendarMonth(month),to:addCalendarDays(shiftCalendarMonth(month,1),-1)};}
export function monthGrid(month:string){
  const first=calendarMonth(month),weekday=new Date(dateValue(first)).getUTCDay();
  const start=addCalendarDays(first,-weekday);
  const count=Math.ceil((weekday+Number(monthWindow(month).to.slice(-2)))/7)*7;
  return Array.from({length:count},(_,i)=>addCalendarDays(start,i));
}
export function calendarDateLabel(date:string,options:Intl.DateTimeFormatOptions){
  return new Intl.DateTimeFormat("en-US",{...options,timeZone:"UTC"}).format(new Date(dateValue(date)));
}
type Operation=BookingListItem["operations"][number];
export function matchesCalendarOperation(op:Operation,f:BookingListFilters){
  return (!f.operation||op.type===f.operation)&&(!f.operationStatus||op.status===f.operationStatus)&&
    (!f.employee||!!op.employeeIds?.includes(f.employee))&&(!f.unassigned||(!op.employees.length&&!['completed','canceled'].includes(op.status)));
}
export type CalendarEntry={booking:BookingListItem;operation:Operation|null;sort:string};
export type CalendarDay={bookings:Set<string>;deliveries:number;pickups:number;entries:CalendarEntry[]};
export function calendarDays(items:BookingListItem[],from:string,to:string,timezone:string,filters:BookingListFilters){
  const days=new Map<string,CalendarDay>();
  for(let date=from;date<=to;date=addCalendarDays(date,1))days.set(date,{bookings:new Set(),deliveries:0,pickups:0,entries:[]});
  const seen=new Set<string>();
  for(const booking of items){
    if(seen.has(booking.id))continue;seen.add(booking.id);
    const start=bookingLocalDate(booking.startsAt,timezone);
    // Rental end timestamps are exclusive, including midnight at a date boundary.
    const end=booking.endsAt?bookingLocalDate(new Date(Math.max(Date.parse(booking.startsAt),Date.parse(booking.endsAt)-1)).toISOString(),timezone):start;
    const ops=booking.operations.filter(op=>op.startsAt&&matchesCalendarOperation(op,filters))
      .map(op=>({op,date:bookingLocalDate(op.startsAt!,timezone)}));
    for(const [date,day] of days){
      const scheduled=ops.filter(entry=>entry.date===date).map(entry=>entry.op);
      const overlaps=date>=start&&date<=end;
      const operationFilter=!!(filters.operation||filters.operationStatus||filters.employee||filters.unassigned);
      if(!scheduled.length&&(!overlaps||operationFilter))continue;
      day.bookings.add(booking.id);
      for(const operation of scheduled){
        if(operation.type==="delivery")day.deliveries++;else day.pickups++;
        day.entries.push({booking,operation,sort:operation.startsAt!});
      }
      if(!scheduled.length&&overlaps)day.entries.push({booking,operation:null,sort:date+"T00:00:00Z"});
    }
  }
  for(const day of days.values())day.entries.sort((a,b)=>a.sort.localeCompare(b.sort)||a.booking.number-b.booking.number);
  return days;
}
