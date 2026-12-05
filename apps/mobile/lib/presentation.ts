import type { AssignedJobSummary, JobStatus } from "@servonas/shared";

export function statusLabel(status:JobStatus){return status.replaceAll("_"," ").replace(/\b\w/g,(letter)=>letter.toUpperCase());}
export function timeLabel(value:string|null,timeZone?:string){
  if(!value)return "Time not scheduled";
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"Time not scheduled":new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short",timeZone}).format(date);
}
export function jobSubtitle(job:Pick<AssignedJobSummary,"customerDisplayName"|"serviceName"|"serviceAddress">){
  return [job.customerDisplayName,job.serviceName,job.serviceAddress].filter(Boolean).join(" · ")||"Details available in the job";
}
