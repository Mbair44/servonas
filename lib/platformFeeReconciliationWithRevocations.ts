// Existing financial reconciliation must run even when the new queue is unavailable.
export async function reconcileWithDepositRevocations<T extends object>(
 reconcile:()=>Promise<T>,revoke:()=>Promise<number>,
 report:(message:string)=>void=(message)=>console.error(message)
){
 const result=await reconcile();
 try{return {...result,revokedDepositSessions:await revoke(),revocationScanFailed:false};}
 catch{
  report("Rental deposit revocation scan failed; existing reconciliation completed.");
  return {...result,revokedDepositSessions:0,revocationScanFailed:true};
 }
}
