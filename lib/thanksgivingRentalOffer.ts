import {applyRentalDatePrice,calculateRentalCalendarDays,type RentalDatePrice,type RentalPricingRules} from "./rentalPricing.ts";
import {dateInTimeZone} from "./bookingTime.ts";

export const THANKSGIVING_RENTAL_OFFER="thanksgiving";
export const CHRISTMAS_RENTAL_OFFER="christmas";
export const COPPER_STATE_BOUNCE_BUSINESS_ID="cb25acc0-3623-4c06-9041-89a88f4ad6ed";
export const CHRISTMAS_MESSAGE="Delivered Wednesday, Dec 23 · Picked up Saturday, Dec 26 · One-day price";
const christmasBookingCloses="2026-12-22";
export function christmasBookingOpen(businessId:string,now=new Date()){
 return businessId===COPPER_STATE_BOUNCE_BUSINESS_ID&&dateInTimeZone(now,"America/Phoenix")<=christmasBookingCloses;
}

const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const dateValue=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const fourthThursday=(year:number)=>{const first=new Date(year,10,1);return new Date(year,10,1+((4-first.getDay()+7)%7)+21);};

export function thanksgivingRentalWindow(year:number){
 const thanksgiving=fourthThursday(year),delivery=new Date(thanksgiving),pickup=new Date(thanksgiving);
 delivery.setDate(delivery.getDate()-1);pickup.setDate(pickup.getDate()+1);
 return {delivery:dateValue(delivery),thanksgiving:dateValue(thanksgiving),pickup:dateValue(pickup)};
}

export function thanksgivingPricingDate(rentalDate:string){
 return thanksgivingRentalWindow(Number(rentalDate.slice(0,4))).thanksgiving;
}

export function isThanksgivingInflatable(item:{name?:string|null;category?:string|null}){
 return /bounce|slide|combo|obstacle|inflatable/i.test(`${item.name??""} ${item.category??""}`);
}

export function qualifiesForThanksgivingRentalOffer(input:{offer?:unknown;businessId?:string|null;rentalDate:string;rentalEndDate:string;item:{name?:string|null;category?:string|null}}){
 if(input.offer!==THANKSGIVING_RENTAL_OFFER||input.businessId!==COPPER_STATE_BOUNCE_BUSINESS_ID||!datePattern.test(input.rentalDate)||!datePattern.test(input.rentalEndDate)||!isThanksgivingInflatable(input.item))return false;
 const {delivery,pickup}=thanksgivingRentalWindow(Number(input.rentalDate.slice(0,4)));
 return input.rentalDate===delivery&&input.rentalEndDate===pickup;
}

export function thanksgivingOfferPricingRules(rules:RentalPricingRules):RentalPricingRules{
 return {...rules,allowMultiDay:true,additionalDayPricingType:"percentage_discount",additionalDayDiscountPercent:100};
}

export function christmasRentalWindow(){return {delivery:"2026-12-23",christmas:"2026-12-25",pickup:"2026-12-26"};}
export function christmasPricingDate(){return christmasRentalWindow().delivery;}
const validCivilDate=(value:string)=>datePattern.test(value)&&new Date(`${value}T00:00:00Z`).toJSON()?.slice(0,10)===value;
export function qualifiesForChristmasRentalOffer(input:{offer?:unknown;businessId?:string|null;rentalDate:string;rentalEndDate:string;item:{name?:string|null;category?:string|null};now?:Date}){
 if(input.offer!==CHRISTMAS_RENTAL_OFFER||!input.businessId||!christmasBookingOpen(input.businessId,input.now)||!validCivilDate(input.rentalDate)||!validCivilDate(input.rentalEndDate)||!isThanksgivingInflatable(input.item))return false;
 const {delivery,pickup}=christmasRentalWindow();
 return input.rentalDate===delivery&&input.rentalEndDate===pickup;
}

/** Public customers may only request a single day, except for the exact tenant offer. */
export function assertPublicRentalPeriod(input:{offer?:unknown;businessId:string;rentalDate:string;rentalEndDate:string;item?:{name?:string|null;category?:string|null};now?:Date}){
 if(input.offer===CHRISTMAS_RENTAL_OFFER){
  if(!input.item||!qualifiesForChristmasRentalOffer({...input,item:input.item}))throw new Error("This Christmas offer is unavailable for these dates or rentals.");
 }else if(input.offer===THANKSGIVING_RENTAL_OFFER){
  if(!input.item||!qualifiesForThanksgivingRentalOffer({...input,item:input.item}))throw new Error("This Thanksgiving offer is unavailable for these dates or rentals.");
 }else if(input.rentalDate!==input.rentalEndDate)throw new Error("Online booking is available for one rental day. Call or text the business for a multi-day rental.");
}

/**
 * Server-owned promotion decision.  The rental window remains the inventory
 * window; pricing is deliberately resolved from the holiday reference date.
 */
export function rentalOfferPricingContext(input:{offer?:unknown;businessId?:string|null;rentalDate:string;rentalEndDate:string;item:{name?:string|null;category?:string|null};now?:Date}){
 if(qualifiesForChristmasRentalOffer(input))return {kind:CHRISTMAS_RENTAL_OFFER,pricingDate:christmasPricingDate(),includedDays:calculateRentalCalendarDays(christmasRentalWindow().delivery,christmasRentalWindow().pickup)} as const;
 if(qualifiesForThanksgivingRentalOffer(input))return {kind:THANKSGIVING_RENTAL_OFFER,pricingDate:thanksgivingPricingDate(input.rentalDate)} as const;
 return null;
}

export function applyRentalOfferPrice(datePrice:RentalDatePrice,days:number,rules:RentalPricingRules,offer:ReturnType<typeof rentalOfferPricingContext>){
 if(offer?.kind!=="christmas")return {...applyRentalDatePrice(datePrice,days,offer?thanksgivingOfferPricingRules(rules):rules),christmasExtraDays:null};
 const christmasExtraDays=days-offer.includedDays;
 const price=applyRentalDatePrice(datePrice,1+christmasExtraDays,{...rules,maxRentalDays:null,allowMultiDay:christmasExtraDays===0||rules.allowMultiDay});
 return {...price,rentalDays:days,christmasExtraDays,datePricingSnapshot:{...price.datePricingSnapshot,christmasExtraDays}};
}
