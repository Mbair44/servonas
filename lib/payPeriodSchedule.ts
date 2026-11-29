export const payPeriodCadences=["weekly","biweekly","semimonthly","monthly"] as const;
export type PayPeriodCadence=typeof payPeriodCadences[number];
export type PayPeriodDraft={cadence:PayPeriodCadence;anchorDate:string;effectiveStartDate:string;paydayOffsetDays:number};
export type CalendarPeriod={startsOn:string;endsOn:string;scheduledPayday:string};

const dayMs=86400000;
const dateMs=(date:string)=>Date.parse(`${date}T00:00:00Z`);
const dateAt=(value:number)=>new Date(value).toISOString().slice(0,10);
const addDays=(date:string,days:number)=>dateAt(dateMs(date)+days*dayMs);
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(dateMs(date));
const monthStart=(date:string)=>`${date.slice(0,7)}-01`;
const monthEnd=(date:string)=>dateAt(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),0));
const floorDiv=(value:number,divisor:number)=>Math.floor(value/divisor);

export function validatePayPeriodDraft(input:{cadence:string;anchorDate:string;effectiveStartDate:string;paydayOffsetDays:number}){
 const errors:string[]=[];
 if(!payPeriodCadences.includes(input.cadence as PayPeriodCadence))errors.push("Choose a supported pay frequency.");
 if(!validDate(input.anchorDate))errors.push("Choose a valid anchor date.");
 if(!validDate(input.effectiveStartDate))errors.push("Choose a valid effective start date.");
 if(!Number.isInteger(input.paydayOffsetDays)||input.paydayOffsetDays<0||input.paydayOffsetDays>366)errors.push("Payday offset must be a whole number from 0 through 366.");
 if(input.cadence==="semimonthly"&&validDate(input.anchorDate)&&!input.anchorDate.endsWith("-01"))errors.push("Semi-monthly schedules use calendar halves; choose the first day of a month as the anchor.");
 if(input.cadence==="monthly"&&validDate(input.anchorDate)&&!input.anchorDate.endsWith("-01"))errors.push("Monthly schedules begin on the first day of a month; choose the first day as the anchor.");
 return errors;
}

/** Mirrors PP2's DATE-only PostgreSQL calendar math for a preview; no records are written. */
export function previewPayPeriods(draft:PayPeriodDraft,fromDate=draft.effectiveStartDate,count=3):CalendarPeriod[]{
 if(validatePayPeriodDraft(draft).length||!validDate(fromDate)||count<1)return [];
 const periods:CalendarPeriod[]=[];let cursor=fromDate;
 while(periods.length<count){let startsOn:string,endsOn:string;
  if(draft.cadence==="weekly"||draft.cadence==="biweekly"){const span=draft.cadence==="weekly"?7:14,offset=floorDiv((dateMs(cursor)-dateMs(draft.anchorDate))/dayMs,span)*span;startsOn=addDays(draft.anchorDate,offset);endsOn=addDays(startsOn,span-1);}
  else if(draft.cadence==="semimonthly"){const first=monthStart(cursor);if(Number(cursor.slice(8,10))<=15){startsOn=first;endsOn=addDays(first,14);}else{startsOn=addDays(first,15);endsOn=monthEnd(cursor);}}
  else{startsOn=monthStart(cursor);endsOn=monthEnd(cursor);}
  periods.push({startsOn,endsOn,scheduledPayday:addDays(endsOn,draft.paydayOffsetDays)});cursor=addDays(endsOn,1);
 }
 return periods;
}

export function scheduleConflictMessage(draft:PayPeriodDraft,persisted:{starts_on:string;ends_on:string}[]){
 const latest=persisted.reduce<string|null>((latest,period)=>!latest||period.ends_on>latest?period.ends_on:latest,null);
 if(!latest)return null;
 if(draft.effectiveStartDate<=latest)return `Existing pay periods run through ${latest}. A revised schedule must begin after that date so historical and generated periods are never rewritten.`;
 return null;
}
