// Offline planning only. Input is metadata from trusted Stripe delivery logs
// and the application ledger. This program never sends events or payments.
export function planRecovery(deliveries,ledger,{endpoint,live}){
 if(!/^we_[A-Za-z0-9]+$/.test(endpoint)||typeof live!=='boolean')throw Error('Explicit endpoint and mode required');
 const byKey=new Map(), stored=new Map();
 const valid=e=>/^evt_[A-Za-z0-9]+$/.test(e.eventId)&&/^acct_[A-Za-z0-9]+$/.test(e.accountId)&&typeof e.live==='boolean';
 const key=e=>[e.live,e.accountId,e.eventId].join(':');
 for(const e of ledger){if(!valid(e))throw Error('Invalid ledger identity');const k=key(e);if(stored.has(k))throw Error('Duplicate ledger identity');stored.set(k,e)}
 for(const e of deliveries){
  if(!valid(e)||e.endpoint!==endpoint||e.live!==live)throw Error('Delivery scope mismatch');
  if(!byKey.has(key(e)))byKey.set(key(e),[]);byKey.get(key(e)).push(e);
 }
 return [...byKey].map(([k,attempts])=>{
  const e=attempts[0],l=stored.get(k);
  const types=new Set(attempts.map(x=>x.type));
  let action='review';
  if(types.size!==1||!e.type||(l&&l.type!==e.type))action='review_identity';
  else if(l?.status==='processed')action='already_processed';
  else if(l?.status==='processing')action='review_active_or_expired_claim';
  else if(l && !['failed','retryable'].includes(l.status))action='review';
  else if(attempts.some(x=>x.delivery==='delivered'))action='review_ack_without_completion';
  else if(attempts.every(x=>['failed','pending'].includes(x.delivery)))action='candidate_for_authorized_stripe_resend';
  return {eventId:e.eventId,accountId:e.accountId,action,attempts:attempts.length};
 });
}
