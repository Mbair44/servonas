/** The revision contract currently supports exclusive tax and no added delivery fee. */
export function smartUpsellRevisionPriceSupported(input:{additionalDeliveryFeeCents:number;taxCents:number;taxSnapshot:unknown}){
 if(!Number.isSafeInteger(input.additionalDeliveryFeeCents)||input.additionalDeliveryFeeCents!==0||
    !Number.isSafeInteger(input.taxCents)||input.taxCents<0)return false;
 if(input.taxCents===0)return true;
 if(!input.taxSnapshot||typeof input.taxSnapshot!=="object")return false;
 const snapshot=input.taxSnapshot as {display_mode?:unknown;settings?:{displayMode?:unknown}};
 return (snapshot.display_mode??snapshot.settings?.displayMode)==="exclusive";
}
