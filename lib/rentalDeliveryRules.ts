export type RentalDeliveryRule={id:string;active:boolean;categories:string[];minimumRentalSubtotalCents:number;deliveryFeeOverrideCents?:number|null;cityOverrides?:Record<string,number|null>;zoneOverrides?:Record<string,number|null>;pickupEnabled?:boolean;pickupMinimumSubtotalCents?:number|null;capacity?:Record<string,{threshold:number;surchargeCents:number}>};
export type RentalDeliveryClassification={kind:"furniture_only"|"inflatable_only"|"mixed"|"other";categories:string[];physicalQuantities:Record<string,number>};
export function furnitureMileageOverride(rule:RentalDeliveryRule,input:{classification:RentalDeliveryClassification;city:string;distanceMiles?:number|null}):number|null{
 if(input.classification.kind!=="furniture_only")return rule.deliveryFeeOverrideCents??null;
 const city=input.city.trim().toLowerCase();
 if(rule.cityOverrides&&Object.prototype.hasOwnProperty.call(rule.cityOverrides,city))return rule.cityOverrides[city]??null;
 if(input.distanceMiles!=null&&Number.isFinite(input.distanceMiles)&&input.distanceMiles>=0){
  const tier=Object.entries(rule.zoneOverrides??{}).filter(([key])=>key.trim()!==""&&Number.isFinite(Number(key))&&Number(key)>=0)
   .sort(([a],[b])=>Number(a)-Number(b)).find(([key])=>input.distanceMiles!<=Number(key));
  if(tier)return tier[1]??null;
 }
 return rule.deliveryFeeOverrideCents??null;
}
export function classifyRentalDelivery(lines:Array<{kind:string;category?:string|null;quantity:number;components?:Array<{category?:string|null;quantity:number}>}>):RentalDeliveryClassification{
 const categories=new Set<string>(),physical:Record<string,number>={};let furniture=false,inflatable=false;
 for(const line of lines){const parts=line.components?.length?line.components.map(component=>({...component,quantity:component.quantity*line.quantity})): [{category:line.category,quantity:line.quantity}];for(const part of parts){const category=String(part.category??"");if(category)categories.add(category);const lower=category.toLowerCase();if(/table|chair|furniture|seating/.test(lower))furniture=true;else if(/bounce|inflatable|slide|obstacle|combo/.test(lower))inflatable=true;else if(category){}physical[category]=(physical[category]??0)+part.quantity;}}
 return {kind:furniture&&inflatable?"mixed":furniture?"furniture_only":inflatable?"inflatable_only":"other",categories:[...categories],physicalQuantities:physical};
}
export function evaluateRentalDeliveryRule(rule:RentalDeliveryRule|undefined,input:{classification:RentalDeliveryClassification;rentalSubtotalCents:number;pickup:boolean;zone?:string;overrideFurnitureMinimum?:boolean}){if(!rule||!rule.active)return {eligible:true,feeCents:null as number|null};if(input.pickup){if(!rule.pickupEnabled)return {eligible:false,feeCents:0,message:"Customer pickup is not available for this rental."};const minimum=rule.pickupMinimumSubtotalCents??0;if(input.rentalSubtotalCents<minimum)return {eligible:false,feeCents:0,message:`Customer pickup requires a $${(minimum/100).toFixed(2)} minimum rental order.`};return {eligible:true,feeCents:0};}if(!input.overrideFurnitureMinimum&&input.classification.kind==="furniture_only"&&input.rentalSubtotalCents<rule.minimumRentalSubtotalCents)return {eligible:false,feeCents:0,message:`Furniture delivery requires a $${(rule.minimumRentalSubtotalCents/100).toFixed(2)} minimum rental order.`};return {eligible:true,feeCents:input.zone&&rule.zoneOverrides&&Object.prototype.hasOwnProperty.call(rule.zoneOverrides,input.zone)?rule.zoneOverrides[input.zone]:rule.deliveryFeeOverrideCents??null};}

export function rentalDeliveryRuleFromRow(row: {
 id: string;
 active: boolean;
 categories?: string[] | null;
 minimum_rental_subtotal_cents: number;
 delivery_fee_override_cents?: number | null;
 city_overrides?: Record<string, number | null> | null;
 zone_overrides?: Record<string, number | null> | null;
 pickup_enabled?: boolean;
 pickup_minimum_subtotal_cents?: number | null;
} | null | undefined): RentalDeliveryRule | undefined {
 if(!row)return undefined;
 return {
  id:row.id,active:row.active,categories:row.categories??[],
  minimumRentalSubtotalCents:Number(row.minimum_rental_subtotal_cents),
  deliveryFeeOverrideCents:row.delivery_fee_override_cents,cityOverrides:row.city_overrides??undefined,zoneOverrides:row.zone_overrides??undefined,
  pickupEnabled:row.pickup_enabled,pickupMinimumSubtotalCents:row.pickup_minimum_subtotal_cents,
 };
}

export function rentalDeliveryRuleFromRows(rows: Parameters<typeof rentalDeliveryRuleFromRow>[0][]): RentalDeliveryRule | undefined {
 const active=rows.filter(row=>row?.active);
 if(active.length>1)throw Error("Multiple active rental delivery rules are configured; pricing is unavailable until one rule is deactivated.");
 return rentalDeliveryRuleFromRow(active[0]);
}
