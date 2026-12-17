export function setupAmendmentCommitEnabled(amountPaidCents:number,env:Record<string,string|undefined>=process.env){
 if(env.TICKET39_AMENDMENT_COMMIT_ENABLED!=="true")return false;
 return amountPaidCents>0
  ?env.TICKET39_PAID_AMENDMENT_COMMIT_ENABLED==="true"
  :env.TICKET39_UNPAID_AMENDMENT_COMMIT_ENABLED==="true";
}
