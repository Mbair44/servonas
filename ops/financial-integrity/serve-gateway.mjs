import {readFileSync} from 'node:fs';
import {createGateway} from './gateway.mjs';
// Bind only to loopback. A separately authorized TLS ingress must front this
// process, and direct access to the protected origin must be prevented.
const upstream=process.env.UPSTREAM_ORIGIN;
const allowedHosts=(process.env.ALLOWED_HOSTS??'').split(',').map(x=>x.trim()).filter(Boolean);
const stateFile=process.env.MAINTENANCE_STATE_FILE;
if(!upstream||!stateFile)throw Error('Upstream and trusted state file required');
const isPaused=()=>{try{return readFileSync(stateFile,'utf8').trim()!=='open'}catch{return true}};
const approvedReturns=()=>{try{
 const values=JSON.parse(readFileSync(process.env.APPROVED_RETURNS_FILE,'utf8'));
 return Array.isArray(values)?values:[];
 }catch{return []}};
const customerHosts=(process.env.CUSTOMER_HOSTS??'').split(',').map(x=>x.trim()).filter(Boolean);
const server=createGateway({upstream,allowedHosts,customerHosts,isPaused,approvedReturns});
const port=Number(process.env.PORT??8080);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
server.listen(port,'127.0.0.1');
