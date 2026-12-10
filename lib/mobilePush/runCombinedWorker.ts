export type ReceiptPassResult=Record<string,unknown>&{failed?:boolean;timedOut?:boolean;incomplete?:number;completionFailures?:number};
export async function runCombinedMobilePushWorker(receiptPass:()=>Promise<ReceiptPassResult>,submissionPass:()=>Promise<Record<string,unknown>>):Promise<Record<string,unknown>>{
 let receipt:ReceiptPassResult={skipped:true};
 try{receipt=await receiptPass();}catch{receipt={failed:true,skipped:true};}
 try{const submission=await submissionPass();const receiptOk=receipt.failed!==true&&receipt.timedOut!==true&&receipt.incomplete===0&&receipt.completionFailures===0;return {ok:receiptOk,...submission,receipt};}
 catch{return {ok:false,error:"Push worker failed",receipt};}
}
