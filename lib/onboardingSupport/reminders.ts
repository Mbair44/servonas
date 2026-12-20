import {createHmac,timingSafeEqual} from "node:crypto";
import {setupGoals,type SetupGoal} from "../personalizedSetup";
export const defaultReminderHours=[24,72,168,336];
export function reminderHours(value?:string){
 if(!value)return defaultReminderHours;
 const hours=value.split(",").map(Number);
 return hours.length===4&&hours.every((v,i)=>Number.isSafeInteger(v)&&v>=1&&v<=8760&&(i===0||v>hours[i-1]))?hours:defaultReminderHours;
}
export function dueStage(lastActivity:number,now:number,hours=defaultReminderHours){
 return hours.reduce((stage,h,i)=>now-lastActivity>=h*3600000?i+1:stage,0);
}
export function reminderGoals(goals:SetupGoal[],states:Record<string,unknown>,status:Partial<Record<SetupGoal,boolean|null>>){
 return goals.filter(g=>states[g]!=="deferred"&&status[g]===false);
}
export function resumePath(slug:string){
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error("Invalid workspace");
 return "/app/"+encodeURIComponent(slug)+"/setup";
}
export function unsubscribeToken(business:string,user:string,secret:string,expires:number){
 const payload=Buffer.from(JSON.stringify([business,user,expires])).toString("base64url");
 return payload+"."+createHmac("sha256",secret).update(payload).digest("base64url");
}
export function verifyUnsubscribe(token:string,secret:string,now=Date.now()):[string,string]|null{
 try{
  if(!secret||token.length>500)return null;
  const [payload,signature,...rest]=token.split(".");
  if(!payload||!signature||rest.length)return null;
  const expected=createHmac("sha256",secret).update(payload).digest(),actual=Buffer.from(signature,"base64url");
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
  const [business,user,expires]=JSON.parse(Buffer.from(payload,"base64url").toString());
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuid.test(business)&&uuid.test(user)&&Number.isSafeInteger(expires)&&expires>now?[business,user]:null;
 }catch{return null;}
}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function reminderEmail(goals:SetupGoal[],resume:string,unsubscribe:string,stage=1){
 const labels=goals.map(g=>setupGoals.find(x=>x.id===g)!.label);
 const subject=stage===4?"Your final Servonas setup reminder":"Your Servonas setup is ready to resume";
 const introduction=stage===4?"This is your final setup reminder. You can return whenever you are ready.":"Pick up where you left off. These steps are optional.";
 const text=introduction+"\n"+labels.map(x=>"- "+x).join("\n")+"\nResume setup: "+resume+"\nStop reminders: "+unsubscribe;
 return {subject,text,html:'<div style="font-family:Arial,sans-serif;line-height:1.6;max-width:560px;margin:auto;color:#192d4b"><div style="font-size:24px;font-weight:700;color:#2454d6;border-bottom:2px solid #2454d6;padding:14px 0">Servonas</div><h2>'+escape(subject)+'</h2><p>'+escape(introduction)+'</p><ul>'+labels.map(x=>"<li>"+escape(x)+"</li>").join("")+'</ul><p><a style="display:inline-block;background:#2454d6;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px" href="'+escape(resume)+'">Resume setup</a></p><p style="font-size:13px"><a href="'+escape(unsubscribe)+'">Stop setup reminders</a></p></div>'};
}
