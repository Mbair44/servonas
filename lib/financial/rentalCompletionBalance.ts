export type RentalCompletionBalanceInput={
 subtotalCents?:number|null;
 totalCents:number|null;
 discountCents:number|null;
 amountPaidCents:number|null;
 balanceDueCents?:number|null;
 refundedCents?:number|null;
};

const cents=(value:number|null|undefined)=>Math.max(0,Math.round(Number(value)||0));

export function rentalCompletionBalance(input:RentalCompletionBalanceInput){
 const totalCents=cents(input.totalCents);
 const discountCents=Math.min(cents(input.discountCents),cents(input.subtotalCents??totalCents+cents(input.discountCents)));
 const subtotalCents=Math.max(totalCents+discountCents,cents(input.subtotalCents));
 const amountPaidCents=Math.min(totalCents,cents(input.amountPaidCents));
 const calculatedBalance=Math.max(0,totalCents-amountPaidCents);
 const storedBalance=input.balanceDueCents==null?calculatedBalance:cents(input.balanceDueCents);
 return{subtotalCents,totalCents,discountCents,amountPaidCents,balanceDueCents:Math.min(calculatedBalance,storedBalance)};
}

/** The balance that may be collected from a booking at this instant. */
export function authoritativeBookingBalance(totalCents:number|null,amountPaidCents:number|null,balanceDueCents:number|null,refundedCents:number|null=0){
 const total=cents(totalCents);
 const paid=Math.max(0,cents(amountPaidCents)-Math.min(cents(refundedCents),cents(amountPaidCents)));
 const stored=cents(balanceDueCents);
 return Math.max(0,Math.min(total-paid,stored));
}
