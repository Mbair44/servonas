export type CheckoutRecoveryResult=
  | {kind:"resume";url:string}
  | {kind:"completed";status:string}
  | {kind:"pending";status:string}
  | {kind:"unknown";message:string};

export async function reconcileCheckoutAttempt(fetcher:typeof fetch,path:string,attemptId:string,identity:string):Promise<CheckoutRecoveryResult>{
  try{
    const response=await fetcher(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({attemptId,identity}),cache:"no-store"});
    const result=await response.json() as {status?:string;resumeUrl?:string};
    if(!response.ok||result.status==="unknown")return {kind:"unknown",message:"The checkout attempt could not be verified."};
    if(result.resumeUrl)return {kind:"resume",url:result.resumeUrl};
    if(result.status==="finalized"||result.status==="invoice_later")return {kind:"completed",status:result.status};
    return {kind:"pending",status:result.status??"unknown"};
  }catch{return {kind:"unknown",message:"Checkout status could not be checked."};}
}
