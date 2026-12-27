// Standalone trusted-ingress reference implementation. Never expose directly
// without TLS and an ingress policy preventing access to the upstream bypass.
import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {decide} from './maintenance.mjs';
const page=readFileSync(new URL('./maintenance.html',import.meta.url));
const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
export function createGateway({upstream, isPaused=()=>true, allowedHosts, customerHosts=[], approvedReturns=()=>[], localTest=false}){
 const target=new URL(upstream);
 if(target.username||target.password||target.search||target.hash||target.pathname!=='/'||
    (target.protocol!=='https:'&&!(localTest&&target.protocol==='http:'&&target.hostname==='127.0.0.1')))
  throw Error('A fixed HTTPS upstream origin is required');
 const hosts=new Set(allowedHosts.map(h=>h.toLowerCase()));
 const customers=new Set(customerHosts.map(h=>h.toLowerCase()));
 if([...customers].some(h=>!hosts.has(h)))throw Error('Customer hosts must be allowlisted');
 if(!hosts.size)throw Error('Explicit customer host allowlist required');
 const server=http.createServer((req,res)=>{
  const host=(req.headers.host??'').toLowerCase();
  const path=req.url??'/';
  if(!hosts.has(host)||!path.startsWith('/')||path.startsWith('//')){
   res.writeHead(400);return res.end();
  }
  const paused=isPaused();
  let action=decide(req.method??'GET',path,paused,approvedReturns());
  if(paused&&customers.has(host)&&action==='pass')action='page';
  if(action==='reject'){res.writeHead(400,{'Cache-Control':'no-store'});return res.end()}
  if(action==='page'){
   res.writeHead(path.split('?')[0]==='/scheduled-maintenance'?200:503,{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Retry-After':'300',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options':'nosniff'});
   return res.end(req.method==='HEAD'?undefined:page);
  }
  if(action==='retry'){
   res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'300'});
   return res.end(JSON.stringify({error:'Scheduled maintenance. Please try again shortly.'}));
  }
  // Authentication and tenant authorization remain with the upstream.
  // Never trust client-supplied forwarding headers.
  const connectionTokens=String(req.headers.connection??'').toLowerCase().split(',').map(x=>x.trim());
  const headers=Object.fromEntries(Object.entries(req.headers).filter(([k])=>
   !hop.has(k)&&!connectionTokens.includes(k)&&k!=='forwarded'&&!k.startsWith('x-forwarded-')&&k!=='x-real-ip'));
  headers.host=host;
  const proxy=(target.protocol==='https:'?https:http).request({
   protocol:target.protocol,hostname:target.hostname,port:target.port||undefined,
   method:req.method,path,headers
  },up=>{
   const out=Object.fromEntries(Object.entries(up.headers).filter(([k])=>!hop.has(k)));
   res.writeHead(up.statusCode??502,out);up.pipe(res);
  });
  proxy.on('error',()=>{if(!res.headersSent)res.writeHead(503,{'Retry-After':'300','Cache-Control':'no-store'});res.end()});
  req.on('aborted',()=>proxy.destroy());req.pipe(proxy);
 });
 return server;
}
