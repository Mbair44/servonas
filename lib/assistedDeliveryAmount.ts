export function resolveAssistedDeliveryAmount(
 quote:{eligible:boolean;requiresQuote:boolean;feeCents:number}|null,
 enteredCents:()=>number,
):number{
 if(quote&&!quote.eligible)throw new Error(quote.requiresQuote?"This address requires a custom delivery quote.":"This address is outside the delivery area.");
 return quote?quote.feeCents:enteredCents();
}
