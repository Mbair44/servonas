import {readFileSync} from 'node:fs';
import {planRecovery} from './reconcile.mjs';
// Supply metadata only via stdin. This command cannot contact Stripe.
try{
 const input=JSON.parse(readFileSync(0,'utf8'));
 const result=planRecovery(input.deliveries,input.ledger,input.scope);
 console.log(JSON.stringify(result,null,2));
}catch{console.error('Invalid or inconsistent recovery metadata.');process.exitCode=1}
