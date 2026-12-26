const text=(form:FormData,key:string)=>String(form.get(key)??"").trim();
function cents(raw:string):number{
 if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("Enter a valid nonnegative delivery amount.");
 const value=Math.round(Number(raw)*100);
 if(!Number.isSafeInteger(value))throw Error("Delivery amount is too large.");
 return value;
}
export function parseRentalDeliveryRuleForm(form:FormData){
 const minimum=text(form,"minimumRentalSubtotal")||"0";
 const raw=text(form,"deliveryFeeOverride");
 const mode=text(form,"deliveryFeeMode")||(raw&&raw!=="inherit"?"custom":"inherit");
 if(!["inherit","free","custom"].includes(mode))throw Error("Invalid delivery fee mode.");
 const general=mode==="inherit"?null:mode==="free"?0:cents(raw);
 const zones:Record<string,number|null>={};
 for(const key of new Set([...form.keys()].filter(key=>key.startsWith("zoneOverride_")))){
  const zone=key.slice("zoneOverride_".length),choice=text(form,key);
  if(!/^\d+(?:\.\d+)?$/.test(zone)||Number(zone)<=0||!["inherit","free","custom"].includes(choice))throw Error("Invalid delivery zone.");
  zones[zone]=choice==="inherit"?null:choice==="free"?0:cents(text(form,"zoneFee_"+zone));
 }
 return {name:text(form,"name")||"Rental delivery rule",active:form.get("active")==="on",
  categories:form.getAll("category").map(String).filter(Boolean),
  minimum_rental_subtotal_cents:cents(minimum),delivery_fee_override_cents:general,zone_overrides:zones};
}
export function rentalDeliveryOverrideMode(value:number|null|undefined):"inherit"|"free"|"custom"{
 return value==null?"inherit":value===0?"free":"custom";
}
