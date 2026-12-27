import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
const page=readFileSync(new URL('./maintenance.html',import.meta.url),'utf8');
const punch=/^\/api\/v1\/mobile\/businesses\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/timekeeping\/(clock-in|clock-out|start-break|end-break)$/i;
const timeRead=/^\/api\/v1\/mobile\/businesses\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/timekeeping(\/timecards)?$/i;
const scoped=/^\/(app|tech|booking|book|manage-booking|upsell|offer|invoice|estimate|api|sites)(\/|$)/;
const webhooks=new Set(['/api/stripe/webhook','/api/stripe/subscription-webhook']);
// This policy must run at trusted ingress before application processing. A pass
// always delegates to the existing authenticated application and its checks.
const rentalReturn=/^\/api\/v1\/mobile\/businesses\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/rental-operations\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/return$/i;
export function decide(method, rawUrl, paused=true, approvedReturns=[]){
 method=method.toUpperCase();
 const rawPath=rawUrl.split('?')[0];
 if (!rawPath.startsWith('/') || /[%\\]/.test(rawPath) || rawPath.includes('//') ||
     rawPath.split('/').some(x=>x==='.'||x==='..')) return 'reject';
 if(rawPath==='/scheduled-maintenance' && (method==='GET'||method==='HEAD'))return 'page';
 if(!paused)return 'pass';
 if(method==='POST' && rentalReturn.test(rawPath) && approvedReturns.includes(rawPath))return 'pass-authenticated';
 if(method==='POST' && punch.test(rawPath))return 'pass-authenticated';
 if((method==='GET'||method==='HEAD') && timeRead.test(rawPath))return 'pass-authenticated';
 if(webhooks.has(rawPath))return 'retry';
 if(scoped.test(rawPath)||!['GET','HEAD','OPTIONS'].includes(method)){
  return rawPath.startsWith('/api/')||!['GET','HEAD'].includes(method)?'retry':'page';
 }
 return 'pass';
}
// Local responder only. The pass result is a simulation, never a proxy or an auth grant.
export function localServer(isPaused=()=>true){
 return createServer((req,res)=>{
  const action=decide(req.method,req.url,isPaused());
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(action==='page'){
   res.writeHead(req.url.split('?')[0]==='/scheduled-maintenance'?200:503,{
    'Content-Type':'text/html; charset=utf-8','Retry-After':'300',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});
   return res.end(req.method==='HEAD'?'':page);
  }
  if(action==='retry'){
   res.writeHead(503,{'Content-Type':'application/json','Retry-After':'300'});
   return res.end(JSON.stringify({error:'Temporarily unavailable for scheduled maintenance. Please try again shortly.'}));
  }
  res.writeHead(action==='reject'?400:200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({action,simulation:true}));
 });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
 localServer().listen(0,'127.0.0.1',function(){console.log('Local maintenance preview on port '+this.address().port)});
