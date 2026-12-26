export type DeliveryFields={address:string;city:string;zipCode:string;googlePlaceId:string};
export function invalidateDeliveryFields(fields:DeliveryFields,edited:string):DeliveryFields{
 return {...fields,googlePlaceId:"",
  ...(edited==="address"?{city:"",zipCode:""}:edited==="city"?{zipCode:""}:edited==="zipCode"?{city:""}:{})};
}
export function canAuthorizeDeliveryQuote(input:{
 ready:boolean;quote:{expiresAt:number;consentTermsKey:string}|null;
 currentQuote:{expiresAt:number;consentTermsKey:string}|null;acceptedTermsKey:string|null;now:number;
}){
 return Boolean(input.ready&&input.quote&&input.quote===input.currentQuote&&input.quote.expiresAt>input.now&&
  input.acceptedTermsKey===input.quote.consentTermsKey);
}
