export type TimeBreak={startedAt:string;endedAt:string|null;paid:boolean};
export type TimeShift={clockInAt:string;clockOutAt:string|null;breaks:TimeBreak[]};
const minutes=(start:string,end:string)=>Math.max(0,Math.round((Date.parse(end)-Date.parse(start))/60000));
export const shiftMinutes=(shift:TimeShift,at=new Date().toISOString())=>minutes(shift.clockInAt,shift.clockOutAt??at);
export const paidBreakMinutes=(shift:TimeShift,at=new Date().toISOString())=>shift.breaks.filter(item=>item.paid).reduce((sum,item)=>sum+minutes(item.startedAt,item.endedAt??at),0);
export const unpaidBreakMinutes=(shift:TimeShift,at=new Date().toISOString())=>shift.breaks.filter(item=>!item.paid).reduce((sum,item)=>sum+minutes(item.startedAt,item.endedAt??at),0);
export const payableMinutes=(shift:TimeShift,at=new Date().toISOString())=>shiftMinutes(shift,at)-unpaidBreakMinutes(shift,at);
export const regularAndOvertime=(totalMinutes:number,thresholdMinutes:number)=>({regularMinutes:Math.min(totalMinutes,thresholdMinutes),overtimeMinutes:Math.max(0,totalMinutes-thresholdMinutes)});
export const hours=(value:number)=>`${Math.floor(value/60)}h ${value%60}m`;
