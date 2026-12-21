import {bindTenantTaxLifecycle,loadTenantTaxEligibility} from "../taxLifecycle/accepted.ts";
import {assertLegacyBookingChange} from "@/lib/rentalBookingPresentation";
import {resolveRentalDatePrice} from "@/lib/rentalDatePricing";
import {validateRentalPromo} from "@/lib/discounts";
import {calculateRentalCalendarDays,applyRentalDatePrice,resolveRentalPricingRules} from "@/lib/rentalPricing";
import {incrementalDepositCents} from "@/lib/bookingManage/stagedAmendments";
import type {RentalItemAddition} from "@/lib/bookingManage/addRentalItems";
import {readAcceptedRentalSetup,setupServiceSelectionSnapshot} from "@/lib/rentalSetupService";
import {quoteSetupAmendment,preserveAcceptedSetupBaseline} from "@/lib/bookingManage/setupAmendment";
import {amendmentFinancialConsequences} from "@/lib/bookingManage/amendmentFinancialConsequences";
import {bookingTaxProvider} from "@/lib/bookingTaxProvider";
import type {BookingTaxProvider} from "@/lib/bookingTax";
import {allocateSetupAmendmentDiscount,type SavedTaxLine} from "@/lib/bookingManage/setupDiscountAllocation";
import {resolveStripeTaxClassification} from "@/lib/stripeTaxCodes";

import {loadElectricalSnapshot} from "@/lib/electricalConfiguration";
import {electricalCoverageLabel} from "@/lib/electricalOperations";

type Db=any;
export async function previewBookingItemAmendment(db:Db,input:{businessId:string;bookingId:string;items:RentalItemAddition[];setupProductIds?:string[];actor?:{userId:string;role:"owner"|"admin"|"manager"|"staff"|"customer"};complimentaryReason?:string},taxProviderFactory:typeof bookingTaxProvider=bookingTaxProvider){
 // The rental form sends an empty setup array when no setup change was
 // requested. Treat that as a rental-only request; an empty array without
 // rental additions still means an explicit setup removal.
 const setupProductIds=input.items.length&&input.setupProductIds?.length===0?undefined:input.setupProductIds;
 if(!setupProductIds)await assertLegacyBookingChange(db,input.businessId,input.bookingId);
 const {data:booking,error}=await db.from("bookings").select("id,business_id,customer_id,status,updated_at,rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,discount_cents,tax_cents,delivery_fee_cents,total_cents,amount_paid_cents,refunded_cents,discount_code,discount_snapshot,tax_snapshot,electrical_snapshot,power_selection,balance_due_cents,booking_items(inventory_item_id,quantity,unit_price_cents,operator_charge_cents,inventory_items(category))").eq("id",input.bookingId).eq("business_id",input.businessId).maybeSingle();
 if(error||!booking||!["pending_payment","paid","confirmed"].includes(booking.status))throw new Error("This booking cannot be amended.");
 const ids=[...new Set(input.items.map(item=>item.inventoryItemId))];if((!ids.length&&!setupProductIds)||ids.length!==input.items.length)throw new Error("Choose rentals or change the setup selection.");
 const [{data:settings},{data:items,error:itemError},{data:options,error:optionsError},{data:setupSettings}]=await Promise.all([
  db.from("booking_settings").select("timezone,rental_deposit_percent,standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents,max_rental_days").eq("business_id",input.businessId).maybeSingle(),
  ids.length?db.from("inventory_items").select("id,name,image_url,daily_price_cents,allow_quantity,standard_rental_hours_override,allow_multi_day_override,additional_day_pricing_type_override,additional_day_discount_percent_override,additional_day_flat_rate_cents_override,max_rental_days_override").eq("business_id",input.businessId).in("id",ids).eq("active",true):Promise.resolve({data:[],error:null}),
  ids.length?db.from("inventory_item_booking_options").select("id,inventory_item_id,name,required,inventory_item_booking_option_choices(id,label,price_adjustment_cents)").eq("business_id",input.businessId).in("inventory_item_id",ids):Promise.resolve({data:[],error:null}),
  db.from("rental_setup_service_settings").select("enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides,taxable,tax_code").eq("business_id",input.businessId).maybeSingle(),
 ]);if(!settings||itemError||optionsError||!items||items.length!==ids.length)throw new Error("One or more selected rentals are unavailable.");
 const tz=settings.timezone??"America/Phoenix",date=(value:string)=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));const p=new Map(parts.map(x=>[x.type,x.value]));return `${p.get("year")}-${p.get("month")}-${p.get("day")}`;};
 const days=calculateRentalCalendarDays(date(booking.rental_starts_at),date(booking.rental_ends_at)),byId=new Map(items.map((item:any)=>[item.id,item]));
 const selected=new Map(input.items.map(item=>[item.inventoryItemId,item.options??[]]));
 const added=await Promise.all(input.items.map(async request=>{const item:any=byId.get(request.inventoryItemId);if(!item.allow_quantity&&Number(request.quantity)!==1)throw new Error(`${item.name} can only be added once.`);const configured=(options??[]).filter((option:any)=>option.inventory_item_id===item.id),requested=selected.get(item.id)??[];const snapshots:any[]=configured.flatMap((option:any)=>{const matches=requested.filter(value=>value.optionId===option.id);if(option.required&&matches.length!==1)throw new Error(`Choose ${option.name}.`);if(matches.length>1)throw new Error(`Choose only one ${option.name}.`);if(!matches.length)return [];const choice=(option.inventory_item_booking_option_choices??[]).find((value:any)=>value.id===matches[0].choiceId);if(!choice)throw new Error(`Choose a valid ${option.name}.`);return[{option_id:option.id,option_name:option.name,choice_id:choice.id,choice_label:choice.label,price_adjustment_cents:Number(choice.price_adjustment_cents)}];});if(requested.some(choice=>!configured.some((option:any)=>(option.inventory_item_booking_option_choices??[]).some((value:any)=>value.id===choice.choiceId))))throw new Error("Choose valid booking options.");const price=applyRentalDatePrice(await resolveRentalDatePrice(db,{businessId:input.businessId,rentalItemId:item.id,rentalDate:date(booking.rental_starts_at),timeZone:tz}),days,resolveRentalPricingRules({standardRentalHours:Number(settings.standard_rental_hours??24),allowMultiDay:Boolean(settings.allow_multi_day_rentals),additionalDayPricingType:settings.additional_day_pricing_type??"full_price",additionalDayDiscountPercent:Number(settings.additional_day_discount_percent??0),additionalDayFlatRateCents:settings.additional_day_flat_rate_cents==null?null:Number(settings.additional_day_flat_rate_cents),maxRentalDays:settings.max_rental_days==null?null:Number(settings.max_rental_days)},item));const optionAdjustmentCents=snapshots.reduce((sum:number,row:any)=>sum+row.price_adjustment_cents,0);return{datePricingSnapshot:price.datePricingSnapshot,baseUnitPriceCents:price.baseUnitPriceCents,additionalDayUnitPriceCents:price.additionalDayUnitPriceCents,rentalDays:price.rentalDays,id:item.id,name:item.name,imageUrl:item.image_url,quantity:Number(request.quantity),unitPriceCents:price.totalUnitPriceCents,optionAdjustmentCents,optionSelections:snapshots,lineTotalCents:(price.totalUnitPriceCents+optionAdjustmentCents)*Number(request.quantity)};}));
 const existing=(booking.booking_items??[]).map((line:any)=>({id:line.inventory_item_id,quantity:Number(line.quantity),rentalUnitPriceCents:Number(line.unit_price_cents),unitPriceCents:Number(line.unit_price_cents)+Math.round(Number(line.operator_charge_cents??0)/Math.max(1,Number(line.quantity)))}));let discount=Number(booking.discount_cents??0),snapshot=booking.discount_snapshot??null;
 if(input.items.length&&booking.discount_code){const promo=await validateRentalPromo(db,{businessId:input.businessId,customerId:booking.customer_id??undefined,code:booking.discount_code,items:[...existing,...added.map(item=>({id:item.id,quantity:item.quantity,rentalUnitPriceCents:item.unitPriceCents,unitPriceCents:item.unitPriceCents}))]});if(promo.ok){discount=promo.discountCents;snapshot=promo.snapshot;}else{discount=0;snapshot=null;}}
 const acceptedSetup=readAcceptedRentalSetup(booking.tax_snapshot);
 const setupRule=setupSettings?.enabled?{enabled:true,name:String(setupSettings.service_name),description:setupSettings.service_description??null,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:setupSettings.prices_by_category??{},productOverrides:setupSettings.product_overrides??{}}:undefined;
 const setupEquipment=(booking.booking_items??[]).map((line:any)=>({inventoryItemId:String(line.inventory_item_id),category:String(line.inventory_items?.category??""),quantity:Number(line.quantity)}));
 const originalSetupIds=acceptedSetup?.equipment?.map((line:any)=>String(line.key))??[];
 const requestedSetupIds=setupProductIds??originalSetupIds;
 const setupAmendment=setupRule&&setupProductIds?(()=>{const originalFeeCents=Number(acceptedSetup?.feeCents??0);if(originalFeeCents>0&&!acceptedSetup)throw new Error("The saved setup selection cannot be verified.");const quote=quoteSetupAmendment({rule:setupRule,equipment:setupEquipment,originalSelectedProductIds:[],proposedSelectedProductIds:requestedSetupIds,originalFeeCents,actor:input.actor??{userId:"customer-manage-link",role:"customer"},complimentaryReason:input.complimentaryReason});return preserveAcceptedSetupBaseline({quote,originalFeeCents,originalEquipment:acceptedSetup?.equipment??[],originalSelectedIds:originalSetupIds,proposedSelectedIds:requestedSetupIds});})():null;
 const setupDelta=setupAmendment?.feeDifferenceCents??0,setupChanged=Boolean(setupAmendment?.acceptanceRequired);
 const taxSettings=booking.tax_snapshot?.settings;
 if(setupChanged&&(!Array.isArray(booking.tax_snapshot?.lines)||booking.tax_snapshot.lines.length===0)&&Number(booking.tax_cents??0)>0)throw new Error("The saved tax lines are unavailable. Accounting review is required before setup can be amended.");
 if(input.items.length&&setupProductIds)throw new Error("Add rentals and change setup in separate amendments.");
 if(setupChanged&&taxSettings?.taxEnabled&&!booking.tax_snapshot?.customerExempt&&!['manual','automatic'].includes(taxSettings.calculationMethod))throw new Error("The saved tax method is unavailable. Accounting review is required before setup can be amended.");
 if(setupChanged&&Number(booking.tax_cents??0)>0&&!taxSettings)throw new Error("The saved tax rules are unavailable. Accounting review is required before setup can be amended.");
 const rate=Number(taxSettings?.manualTaxRateBasisPoints??0);
 if(setupChanged&&taxSettings?.taxEnabled&&!booking.tax_snapshot?.customerExempt&&taxSettings.calculationMethod==="manual"&&taxSettings.manualTaxRateBasisPoints==null)throw new Error("The saved manual tax rate is unavailable. Accounting review is required.");
 if(!Number.isFinite(rate)||rate<0||rate>10000)throw new Error("The saved tax rate is invalid. Accounting review is required.");
 let proposedTaxSnapshot:any=booking.tax_snapshot&&typeof booking.tax_snapshot==="object"?structuredClone(booking.tax_snapshot):{};
 if(setupChanged&&setupAmendment&&setupRule){
  const lines=Array.isArray(proposedTaxSnapshot.lines)?proposedTaxSnapshot.lines:[];
  const previousSetup=lines.filter((line:any)=>String(line.id??"").startsWith("rental_setup_service:")||line.id==="rental_setup_service") as SavedTaxLine[];
  const retained=lines.filter((line:any)=>!String(line.id??"").startsWith("rental_setup_service:")&&line.id!=="rental_setup_service") as SavedTaxLine[];
  const {data:billingTax,error:billingTaxError}=await db.from("business_billing_settings").select("default_service_stripe_tax_code").eq("business_id",input.businessId).maybeSingle();
  if(billingTaxError)throw new Error("Setup tax classification could not be verified.");
  const classification=resolveStripeTaxClassification({component:"Setup and teardown",taxable:setupSettings?.taxable,defaultTaxable:Boolean(taxSettings?.defaultInvoiceItemTaxable),serviceTaxCode:setupSettings?.tax_code,serviceDefaultTaxCode:billingTax?.default_service_stripe_tax_code,automaticTax:Boolean(taxSettings?.taxEnabled)&&taxSettings?.calculationMethod==="automatic"&&!proposedTaxSnapshot.customerExempt,requireServiceCode:true});
  const taxable=classification.taxable,taxEnabled=Boolean(taxSettings?.taxEnabled)&&!proposedTaxSnapshot.customerExempt;
  const setupLines=setupAmendment.proposed.selectedProducts.map(product=>({id:`rental_setup_service:product:${product.inventoryItemId}`,amountCents:product.quantity*product.unitRateCents,taxable,taxCode:classification.taxCode,discountEligible:true}));
  if(setupAmendment.proposed.minimumChargeAdjustmentCents>0)setupLines.push({id:"rental_setup_service:minimum",amountCents:setupAmendment.proposed.minimumChargeAdjustmentCents,taxable,taxCode:classification.taxCode,discountEligible:true});
  const allocation=allocateSetupAmendmentDiscount({retained,previousSetup,proposedSetup:setupLines,savedDiscountCents:discount,snapshot});
  discount=allocation.revisedDiscountCents;
  if(snapshot){snapshot={...snapshot,discountCents:discount,...(snapshot.appliesTo==="order"?{eligibleSubtotalCents:allocation.retained.filter(line=>line.discountEligible!==false).reduce((sum,line)=>sum+line.amountCents+line.discountCents,0)+setupLines.reduce((sum,line)=>sum+line.amountCents,0)}:{})};}
  const taxChanged=[...allocation.proposed,...allocation.changedRetained].filter(line=>taxEnabled&&line.taxable&&line.amountCents>0);
  if(taxSettings?.calculationMethod==="automatic"&&taxChanged.some(line=>line.id.startsWith("rental_setup_service:")&&!line.taxCode))throw new Error("Setup tax classification is required before an automatic-tax amendment can be previewed.");
  let automaticTax:Awaited<ReturnType<ReturnType<typeof bookingTaxProvider>>>|null=null;
  if(taxSettings?.calculationMethod==="automatic"&&taxChanged.length){
   const {data:account,error:accountError}=await db.from("business_payment_accounts").select("provider_account_id").eq("business_id",input.businessId).eq("provider","stripe").maybeSingle();
   if(accountError)throw new Error("Automatic tax account could not be verified.");
   const provider:BookingTaxProvider=taxProviderFactory(account?.provider_account_id,{line1:String(booking.delivery_address??""),city:String(booking.delivery_city??""),state:String(booking.delivery_state??""),postal_code:String(booking.delivery_zip??""),country:"US"},taxSettings.displayMode);
   automaticTax=await provider(taxChanged);
   if(!automaticTax.calculationId||automaticTax.lines.length!==taxChanged.length||new Set(automaticTax.lines.map(line=>line.id)).size!==taxChanged.length||taxChanged.some(line=>!automaticTax!.lines.some(result=>result.id===line.id)))throw new Error("Automatic setup tax response is incomplete.");
  }
  const taxFor=(line:{id:string;amountCents:number;taxable:boolean})=>{const basis=taxEnabled&&line.taxable?line.amountCents:0,providerLine=automaticTax?.lines.find(result=>result.id===line.id);return {taxableBasisCents:basis,taxCents:providerLine?providerLine.taxCents:basis&&taxSettings?.calculationMethod==="manual"?Math.round(basis*rate/(taxSettings.displayMode==="inclusive"?10000+rate:10000)):0,providerDetails:providerLine?.metadata??null};};
  const calculated=allocation.proposed.map(line=>({...line,...taxFor(line)}));
  const revisedRetained=allocation.retained.map(line=>allocation.changedRetained.some(changed=>changed.id===line.id)?{...line,...taxFor(line)}:line);
  const allocations=setupAmendment.proposed.selectedProducts.map((product,index)=>{const line=calculated.find((candidate:any)=>candidate.id===`rental_setup_service:product:${product.inventoryItemId}`)!;const grossCents=product.quantity*product.unitRateCents,discountCents=Number(line.discountCents??0);return {id:`rental_setup:${product.inventoryItemId}:${index}`,productId:product.inventoryItemId,description:product.inventoryItemId,quantity:product.quantity,unitRateCents:product.unitRateCents,grossCents,discountCents,netCents:grossCents-discountCents,taxCents:Number(line.taxCents??0),taxProviderMetadata:line.providerDetails??null,complimentary:product.overrideMode==="complimentary",originallyPaid:product.overrideMode!=="complimentary"&&product.unitRateCents>0};});
  if(setupAmendment.proposed.minimumChargeAdjustmentCents>0){const line=calculated.find((candidate:any)=>candidate.id==="rental_setup_service:minimum")!;const amount=setupAmendment.proposed.minimumChargeAdjustmentCents;allocations.push({id:"rental_setup:minimum",productId:"",description:"Setup minimum adjustment",quantity:1,unitRateCents:amount,grossCents:amount,discountCents:Number(line.discountCents??0),netCents:amount-Number(line.discountCents??0),taxCents:Number(line.taxCents??0),taxProviderMetadata:line.providerDetails??null,complimentary:false,originallyPaid:true});}
  if(allocations.reduce((sum:number,line:any)=>sum+line.grossCents,0)!==setupAmendment.proposed.feeCents)throw new Error("Setup amendment allocation could not be reconciled.");
  if(proposedTaxSnapshot.taxLifecycle?.version===1&&proposedTaxSnapshot.taxLifecycle?.recognition==="final_payment"&&automaticTax&&previousSetup.length===0&&allocation.changedRetained.length===0&&added.length===0){
   const scope=await loadTenantTaxEligibility(db,input.businessId);
   const deltaSnapshot=bindTenantTaxLifecycle({calculationId:automaticTax.calculationId,providerMetadata:automaticTax.metadata,settings:taxSettings,lines:calculated.filter(line=>taxChanged.some(changed=>changed.id===line.id))},scope&&scope.activationId===proposedTaxSnapshot.taxLifecycle.activationId&&scope.businessId===proposedTaxSnapshot.taxLifecycle.businessId?scope:null);
   (proposedTaxSnapshot as any).taxLifecycleAmendment=(deltaSnapshot as any).taxLifecycle;
  } else {
   delete proposedTaxSnapshot.taxLifecycleAmendment;
  }
  const setupSnapshot=setupServiceSelectionSnapshot(setupRule,setupAmendment.proposed);
  proposedTaxSnapshot={...proposedTaxSnapshot,version:2,calculatedAt:new Date().toISOString(),calculationId:automaticTax?.calculationId??proposedTaxSnapshot.calculationId??null,providerMetadata:automaticTax?.metadata??proposedTaxSnapshot.providerMetadata??null,lines:[...revisedRetained,...calculated],setupService:{...setupSnapshot,invoiceLineAllocations:allocations,minimumAdjustmentCents:setupAmendment.proposed.minimumChargeAdjustmentCents}};
 }
 const subtotal=Number(booking.subtotal_cents??0)+added.reduce((sum,item)=>sum+item.lineTotalCents,0)+setupDelta;
 const tax=Array.isArray(proposedTaxSnapshot.lines)?proposedTaxSnapshot.lines.reduce((sum:number,line:any)=>sum+Number(line.taxCents??0),0):Number(booking.tax_cents??0);
 const taxDelta=tax-Number(booking.tax_cents??0),total=Math.max(0,subtotal-discount)+Number(booking.delivery_fee_cents??0)+(taxSettings?.displayMode==="inclusive"?0:tax),paid=Number(booking.amount_paid_cents??0),dueNow=incrementalDepositCents({newTotalCents:total,taxCents:tax,amountPaidCents:paid,depositPercent:Number(settings.rental_deposit_percent??0)});
 const financial=amendmentFinancialConsequences({originalTotalCents:Number(booking.total_cents??0),newTotalCents:total,amountPaidCents:paid,refundedCents:Number(booking.refunded_cents??0)});
 // Preview uses the proposed accepted equipment, without changing the saved snapshot.
 const electricalItems=new Map<string,number>();
 for(const line of [...existing,...added]){
  electricalItems.set(line.id,(electricalItems.get(line.id)??0)+line.quantity);
 }
 const savedGenerator=booking.electrical_snapshot?.generator;
 let electricalImpact:{deviceCount:number|null;state:string;coverage:string;officeReview:boolean}|null=null;
 try {
  const proposedElectrical=await loadElectricalSnapshot(db,input.businessId,
   [...electricalItems].map(([inventoryItemId,quantity])=>({inventoryItemId,quantity})),
   booking.power_selection??booking.electrical_snapshot?.customerAnswer??null,
   savedGenerator?.catalogId&&Number.isSafeInteger(savedGenerator.quantity)&&savedGenerator.quantity>0
    ?{id:savedGenerator.catalogId,quantity:savedGenerator.quantity}:undefined);
  const addedIds=new Set(added.map(item=>item.id));
  const changedItems=proposedElectrical.items.filter(item=>addedIds.has(item.id));
  if(changedItems.some(item=>item.state!=="nonpowered")){
   const changeState=changedItems.some(item=>item.state==="unknown")?"unknown":proposedElectrical.state;
   electricalImpact={deviceCount:proposedElectrical.deviceCount,state:changeState,
    coverage:electricalCoverageLabel(proposedElectrical),officeReview:proposedElectrical.officeReview||changeState==="unknown"};
  }
 } catch {
  if(added.length)electricalImpact={deviceCount:null,state:"unknown",coverage:"Electrical requirements unverified",officeReview:true};
 }
 const {electrical_snapshot:_internalElectrical,...previewBooking}=booking;
 return {booking:previewBooking,electricalImpact,depositPercent:Number(settings.rental_deposit_percent??0),added,requestedItems:input.items,setupAmendment,requestedSetupProductIds:requestedSetupIds,pricingSnapshot:{added,discount_snapshot:snapshot,discount_cents:discount,setupAmendment,taxDeltaCents:taxDelta},oldTotals:{subtotal_cents:Number(booking.subtotal_cents??0),discount_cents:Number(booking.discount_cents??0),tax_cents:Number(booking.tax_cents??0),total_cents:Number(booking.total_cents??0),balance_due_cents:Number(booking.balance_due_cents??0),balance_charge_scheduled_for:booking.balance_charge_scheduled_for??null},newTotals:{subtotal_cents:subtotal,discount_cents:discount,tax_cents:tax,total_cents:total,balance_due_cents:financial.revisedUnpaidCents},requiredPaymentCents:Math.min(dueNow,financial.revisedUnpaidCents),remainingBalanceCents:Math.max(0,financial.revisedUnpaidCents-dueNow),eligibleRefundCents:financial.eligibleRefundCents,proposedTaxSnapshot,proposedSetupSnapshot:proposedTaxSnapshot.setupService??null};
}
