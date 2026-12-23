const conflicts=new Set(["Booking or amendment changed; refresh preview","Standalone item changed or is ambiguous",
 "Tax amendment history changed; refresh preview","Tax calculation expired; refresh preview","Tax calculation expired or account changed",
 "Payment ledger requires reconciliation"]);
export function removalCommitFailure(error:{code?:string;message?:string}) {
 // Connection loss and statement-completion-unknown errors may follow a commit.
 const code=error.code??"";
 if(/^(PT409|40001|40P01|42501|55000|P0001|22[A-Z0-9]{3}|23[A-Z0-9]{3})$/.test(code)){
  const message=conflicts.has(error.message??"")?"The booking or its financial state changed. Refresh the preview before confirming again.":
   "The database rejected this amendment. Refresh the preview or request financial review.";
  return {status:409,body:{error:message,outcome:"rejected"}};
 }
 return {status:504,body:{error:"The save outcome is unknown. Verify the same amendment before making another change.",outcome:"unknown"}};
}
