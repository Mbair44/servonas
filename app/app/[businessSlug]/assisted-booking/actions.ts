"use server";

import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import {bindTenantTaxLifecycle,loadTenantTaxEligibility} from "@/lib/taxLifecycle/accepted";
import {requireWorkspaceCapability,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {canManageCustomers} from "@/lib/access";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {ensureRentalBookingJob} from "@/lib/rentalBookingJob";
import {createRentalDepositPaymentRequest} from "@/lib/communications/rentalPaymentRequest";
import {sendRentalBookingConfirmationSms} from "@/lib/communications/rentalBookingConfirmationSms";
import {STAFF_BOOKING_SMS_CONSENT_VERSION,webBookingSmsConsentDisclosure} from "@/lib/smsConsent";
import {assistedMoneyCents,normalizeAssistedRentalLines,type AssistedRentalLine} from "@/lib/assistedRentalItems";
import {claimManualBookingAllowance,finalizeManualBookingAllowance} from "@/lib/pricing/manualBookings";
import {createHash} from "node:crypto";
import {loadAutomaticTaxPreviewConfiguration} from "@/lib/automaticTaxPreview";
import {calculateBookingTax} from "@/lib/bookingTax";
import {resolveGoogleAddress,verifyGooglePlace} from "@/lib/googleAddress";
import {quoteBusinessDelivery,deliveryQuoteMessage} from "@/lib/deliveryQuote";
import {resolveAssistedDeliveryAmount} from "@/lib/assistedDeliveryAmount";
import {resolveRentalStripeTaxCode,resolveStripeTaxClassification,resolveCatalogAddonTaxClassification} from "@/lib/stripeTaxCodes";
import {resolveRentalDatePrice} from "@/lib/rentalDatePricing";
import {quoteSetupServiceSelection,setupServiceSelectionSnapshot} from "@/lib/rentalSetupService";
import {loadPublicRentalPackages} from "@/lib/publicRentalPackages";
import {allocateBundleRevenue} from "@/lib/rentalBundleResolver";

import {classifyRentalDelivery,evaluateRentalDeliveryRule,furnitureMileageOverride,rentalDeliveryRuleFromRows} from "@/lib/rentalDeliveryRules";

const text=(f:FormData,k:string)=>String(f.get(k)??"").trim();
type DeliveryInventory={id:string;category?:string|null;rental_inventory_categories?:unknown};
async function assistedDeliveryRule(db:NonNullable<ReturnType<typeof getSupabaseAdmin>>,businessId:string,
 inventory:DeliveryInventory[],items:{inventoryItemId:string;quantity:number}[],
 packages:{quantity:number;components:{inventoryItemId:string;quantity:number}[]}[],subtotal:number,city:string,distanceMiles?:number,overrideFurnitureMinimum=false){
 const category=(id:string)=>{
  const item=inventory.find(row=>row.id===id);
  const joined=item?.rental_inventory_categories as {name?:string}|null;
  return joined?.name||item?.category||null;
 };
 const physical=[...items,...packages.flatMap(pkg=>pkg.components.map(part=>({
  inventoryItemId:part.inventoryItemId,quantity:part.quantity*pkg.quantity
 })))];
 const {data,error}=await db.from("rental_delivery_rules").select("*").eq("business_id",businessId).eq("active",true);
 if(error&&error.code!=="42P01")throw new Error("Rental delivery rules could not be verified.");
 const classification=classifyRentalDelivery(physical.map(item=>({kind:"rental",category:category(item.inventoryItemId),quantity:item.quantity})));
 const rule=rentalDeliveryRuleFromRows(data??[]);
 const result=evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:subtotal,pickup:false,zone:city,overrideFurnitureMinimum});
 return result.eligible&&rule&&classification.kind==="furniture_only"
  ?{...result,feeCents:furnitureMileageOverride(rule,{classification,city,distanceMiles})}:result;
}
export async function previewAssistedDelivery(slug:string,placeId:string,entered?:{address:string;city:string;zip:string}, selection?:{items:{inventoryItemId:string;quantity:number;unitPriceCents:number}[];bundleId:string;date?:string;subtotalOverride?:number;overrideMinimumTotal?:boolean}){
 const workspace=await requireWorkspaceCapability(slug,"job_management");
 const {business,role}=workspace;
 if(!canManageCustomers(role)||!await resolveWorkspaceFinancialAccess(workspace)||business.industry_profile!=="party_rental")return {error:"Not authorized."};
 const db=getSupabaseAdmin();if(!db)return {error:"Delivery calculation is unavailable."};
 try{
  if(!placeId&&entered?.address&&entered.city&&entered.zip){
   const resolved=await resolveGoogleAddress({line1:entered.address,city:entered.city,region:"",postalCode:entered.zip,countryCode:"US"});
   if(resolved.status==="verified")placeId=resolved.providerPlaceId??"";
  }
  const address=await verifyGooglePlace(placeId);
  if(!address||!address.streetAddress||!address.city||!address.postalCode)return {error:"Choose a complete address from Google suggestions."};
  const quote=await quoteBusinessDelivery(db,business.id,address);
  if(quote&&!quote.eligible)return {error:quote.requiresQuote?"This address requires a custom delivery quote.":"This address is outside the delivery area."};
  let ruleFee:number|null=null;
  if(selection&&(selection.items.length||selection.bundleId)){
   const {data:inventory,error}=await db.from("inventory_items").select("id,category,rental_inventory_categories(name)").eq("business_id",business.id).eq("active",true);
   if(error)throw new Error("Rental inventory could not be loaded.");
   const packages=selection.bundleId?await loadPublicRentalPackages(db,business.id,selection.bundleId):[];
   if(selection.bundleId&&!packages.length)throw new Error("This package is no longer available.");
   const components=packages.map(pkg=>({quantity:1,components:pkg.items}));
   const subtotal=selection.subtotalOverride??selection.items.reduce((sum,item)=>sum+item.quantity*item.unitPriceCents,0)+(packages[0]?.priceForDate(selection.date??"")??0);
   const rule=await assistedDeliveryRule(db,business.id,inventory??[],selection.items,components,subtotal,address.city,quote?.distanceMiles,selection.overrideMinimumTotal===true);
   if(!rule.eligible)return {error:rule.message};
   ruleFee=rule.feeCents;
  }
  return {address,placeId,feeCents:ruleFee??quote?.feeCents??0,distanceMiles:quote?.distanceMiles,enabled:ruleFee!==null||!!quote};
 }catch(error){return {error:deliveryQuoteMessage(error)};}
}
export async function createEmergencyAssistedBooking(slug:string,form:FormData):Promise<{error?:string;url?:string;quote?:{fingerprint:string;subtotalCents:number;taxCents:number;totalCents:number;depositCents:number;remainingBalanceCents:number}}>{
 const workspace=await requireWorkspaceCapability(slug,"job_management");
 const {supabase,business,role,user}=workspace;
 const financialAccess=await resolveWorkspaceFinancialAccess(workspace);
 if(!canManageCustomers(role)||business.industry_profile!=="party_rental")return {error:"Not authorized."};
 // Elevated RPC is used only after workspace authorization and explicit tenant validation.
 const db=getSupabaseAdmin();if(!db)return {error:"Booking service is unavailable."};
 let created:{booking_id:string;booking_number:number}|null=null,zeroTotal=false,creationMode="payment_link";
 try{
  if(!financialAccess){
   // Operational booking creation never accepts prices, discounts, payment links,
   // overrides, or communication consent from a restricted manager.
   const clean=new FormData();
   for(const key of ["firstName","lastName","email","phone","address","city","zip","googlePlaceId","rentalDate","requestKey","existingCustomer"])
    if(form.has(key))clean.set(key,text(form,key));
   clean.set("rentalItems",text(form,"rentalItems"));
   clean.set("creationMode","create_only");clean.set("discount","0");clean.set("delivery","0");
   form=clean;
  }
  const {data:inventory,error:inventoryError}=await db.from("inventory_items").select("id,name,category,daily_price_cents,allow_quantity,stock_quantity,is_taxable,tax_code,rental_inventory_categories(name,tax_code)").eq("business_id",business.id).eq("active",true);
  if(inventoryError)throw new Error("Rental inventory could not be loaded.");
  const date=text(form,"rentalDate"),requestKey=text(form,"requestKey"),bundleId=text(form,"bundleId");
  creationMode=text(form,"creationMode")||"payment_link";
  if(creationMode!=="payment_link"&&creationMode!=="create_only")throw new Error("Choose a supported booking action.");
  let selectedPackage:Awaited<ReturnType<typeof loadPublicRentalPackages>>[number]|null=null;
  if(bundleId){
   const available=await loadPublicRentalPackages(db,business.id,bundleId);
   selectedPackage=available[0]??null;
   if(!selectedPackage)throw new Error("This package is no longer available.");
  }
  let requestedLines=JSON.parse(text(form,"rentalItems")||"[]") as AssistedRentalLine[];
  if(!Array.isArray(requestedLines))throw new Error("Rental selections are invalid.");
  if(!financialAccess)requestedLines=requestedLines.map(line=>{
   const item=inventory?.find(i=>i.id===line?.inventoryItemId);
   if(!item)throw new Error("A selected rental is no longer available.");
   return {inventoryItemId:item.id,quantity:line.quantity,unitPriceCents:Number(item.daily_price_cents)};
  });
  const directLines=requestedLines.length?normalizeAssistedRentalLines(requestedLines,inventory??[]):[];
  const packageLines=selectedPackage?normalizeAssistedRentalLines(selectedPackage.items.map(item=>({inventoryItemId:item.inventoryItemId,quantity:item.quantity,unitPriceCents:Number(inventory?.find(row=>row.id===item.inventoryItemId)?.daily_price_cents??0)})),inventory??[]):[];
  if(!directLines.length&&!packageLines.length)throw new Error("Choose at least one rental or package.");
  // Validate combined quantities when an individual rental is also in the package.
  const combinedLines=normalizeAssistedRentalLines([...packageLines,...directLines.map(line=>({...line,unitPriceCents:Number(inventory!.find(item=>item.id===line.inventoryItemId)!.daily_price_cents)}))],inventory??[]);
  const staffAddons=JSON.parse(text(form,"staffAddons")||"[]");
  if(!Array.isArray(staffAddons))throw new Error("Booking add-ons are invalid.");
  const setupProductIds=JSON.parse(text(form,"setupProductIds")||"[]");
  if(!Array.isArray(setupProductIds)||setupProductIds.some(id=>typeof id!=="string"))throw new Error("Setup service selections are invalid.");
  let first=text(form,"firstName"),last=text(form,"lastName"),email=text(form,"email"),phone=text(form,"phone");
  let exempt=false;
  const customerId=text(form,"existingCustomer");
  if(customerId){
   const {data:customer,error}=await supabase.from("customers").select("first_name,last_name,email,phone,tax_exempt").eq("id",customerId).eq("business_id",business.id).eq("is_deleted",false).maybeSingle();
   if(error||!customer)throw new Error("Customer not found.");
   exempt=customer.tax_exempt===true;
   first=customer.first_name??"";last=customer.last_name??"";email=customer.email??"";phone=customer.phone??"";
  }
  let address=text(form,"address"),city=text(form,"city"),zip=text(form,"zip");
  let placeId=text(form,"googlePlaceId");
  if(!financialAccess&&!placeId){
   const resolved=await resolveGoogleAddress({line1:address,city,region:"",postalCode:zip,countryCode:"US"});
   if(resolved.status==="verified")placeId=resolved.providerPlaceId??"";
  }
  const {data:deliveryConfig,error:deliveryConfigError}=await db.from("delivery_fee_settings").select("enabled").eq("business_id",business.id).maybeSingle();
  if(deliveryConfigError)throw new Error("Delivery settings could not be verified.");
  let deliveryQuote:Awaited<ReturnType<typeof quoteBusinessDelivery>>=null;
  if(placeId||deliveryConfig?.enabled){
   const verified=placeId?await verifyGooglePlace(placeId):null;
   if(!verified||!verified.streetAddress||!verified.city||!verified.postalCode)throw new Error("Choose a complete delivery address from Google suggestions.");
   address=[verified.streetAddress,verified.unit].filter(Boolean).join(", ");city=verified.city;zip=verified.postalCode;
   deliveryQuote=await quoteBusinessDelivery(db,business.id,verified);
  }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))||new Date(`${date}T12:00:00Z`)<new Date(new Date().toDateString())||!first||!last||!phone||!address||!zip||!requestKey)throw new Error("Complete all required fields.");
  if(!customerId&&email){
   const {data,error}=await db.from("customers").select("tax_exempt").eq("business_id",business.id).eq("is_deleted",false).ilike("email",email.replace(/[\\%_]/g,c=>"\\"+c)).maybeSingle();
   if(error)throw new Error("Customer tax status could not be verified.");
   exempt=data?.tax_exempt===true;
  }
  const [{data:settings,error:settingsError},{data:deliverySettings,error:deliveryError},{data:catalog,error:addonError},{data:setupSettings,error:setupError},tax]=await Promise.all([
   db.from("booking_settings").select("timezone,rental_deposit_percent").eq("business_id",business.id).maybeSingle(),
   db.from("delivery_fee_settings").select("delivery_taxable").eq("business_id",business.id).maybeSingle(),
   db.from("job_addon_catalog").select("id,name,default_unit_price_cents,is_taxable,tax_code").eq("business_id",business.id).eq("is_active",true).eq("visibility","admin_only"),
   db.from("rental_setup_service_settings").select("enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides,taxable,tax_code").eq("business_id",business.id).maybeSingle(),
   loadAutomaticTaxPreviewConfiguration(db as any,business.id,async()=>{
    const result=await resolveGoogleAddress({line1:address,city,region:"",postalCode:zip,countryCode:"US"},placeId||undefined);
    const value=result.status==="verified"?result.normalizedAddress:null;
    if(!value)throw new Error("Verify the delivery address before calculating automatic tax.");
    return {line1:value.line1??"",city:value.city??"",state:value.region??"",postal_code:value.postalCode??"",country:value.countryCode??""};
   }),
  ]);
  if(settingsError||deliveryError||addonError||setupError)throw new Error("Booking pricing settings could not be verified.");
  const priceLines=async (lines:AssistedRentalLine[])=>Promise.all(lines.map(async line=>{
   const item=inventory!.find(row=>row.id===line.inventoryItemId)!;
   if(line.unitPriceCents!==item.daily_price_cents)return line;
   const price=await resolveRentalDatePrice(db,{businessId:business.id,rentalItemId:item.id,rentalDate:date,timeZone:settings?.timezone??business.timezone});
   return {...line,unitPriceCents:price.dateAdjustedBasePriceCents};
  }));
  const [pricedDirect,pricedPackage]=await Promise.all([priceLines(directLines),priceLines(packageLines)]);
  const pricedLines=combinedLines.map(line=>({...line,unitPriceCents:pricedDirect.find(d=>d.inventoryItemId===line.inventoryItemId)?.unitPriceCents??pricedPackage.find(d=>d.inventoryItemId===line.inventoryItemId)!.unitPriceCents}));
  const packagePrice=selectedPackage?.priceForDate(date);
  const directSubtotal=pricedDirect.reduce((sum,line)=>sum+line.unitPriceCents*line.quantity,0);
  const rentalPrice=packagePrice===undefined?undefined:packagePrice+directSubtotal;
  const subtotalOverride=selectedPackage?rentalPrice:text(form,"overrideSubtotal")==="true"?assistedMoneyCents(text(form,"subtotal")):undefined;
  const packageAllocations=packagePrice===undefined?[]:allocateBundleRevenue(pricedPackage.map(line=>({...line,listUnitPriceCents:line.unitPriceCents})),packagePrice);
  const revenue=new Map(packageAllocations.map(line=>[line.inventoryItemId,line.lineTotalCents]));
  for(const line of pricedDirect)revenue.set(line.inventoryItemId,(revenue.get(line.inventoryItemId)??0)+line.unitPriceCents*line.quantity);
  const allocatedLines=selectedPackage?pricedLines.map(line=>({inventoryItemId:line.inventoryItemId,quantity:line.quantity,lineTotalCents:revenue.get(line.inventoryItemId)??0})):subtotalOverride===undefined?null:allocateBundleRevenue(pricedLines.map(line=>({...line,listUnitPriceCents:line.unitPriceCents})),subtotalOverride);
  const allocations=allocatedLines?new Map(allocatedLines.map(line=>[line.inventoryItemId,line.lineTotalCents])):null;
  const rentalLines=pricedLines.map(line=>{
   const item=inventory!.find(row=>row.id===line.inventoryItemId)!;
   const code=resolveRentalStripeTaxCode({itemTaxCode:item.tax_code,categoryTaxCode:(item.rental_inventory_categories as {tax_code?:string|null}|null)?.tax_code,businessDefaultTaxCode:tax.defaultTaxCode});
   return {id:item.id,amountCents:allocations?.get(item.id)??line.unitPriceCents*line.quantity,taxable:item.is_taxable??tax.settings.defaultInvoiceItemTaxable,taxCode:code.taxCode};
  });
  const seenAddons=new Set<string>();
  const addonLines=staffAddons.map(({catalogId,quantity})=>{
   const addon=catalog?.find(row=>row.id===catalogId);
   if(!addon||seenAddons.has(catalogId)||!Number.isInteger(quantity)||quantity<1||quantity>10000)throw new Error("One or more selected add-ons are unavailable.");
   seenAddons.add(catalogId);
   const classification=resolveCatalogAddonTaxClassification({name:addon.name,taxable:Boolean(addon.is_taxable),taxCode:addon.tax_code,defaultAddonTaxCode:tax.defaultAddonTaxCode,automaticTax:tax.settings.taxEnabled&&tax.settings.calculationMethod==="automatic"&&!exempt});
   return {id:`addon:${catalogId}`,amountCents:addon.default_unit_price_cents*quantity,...classification};
  });
  const setupRule=setupSettings?.enabled?{enabled:true,name:String(setupSettings.service_name),description:setupSettings.service_description??null,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:setupSettings.prices_by_category??{},productOverrides:setupSettings.product_overrides??{}}:undefined;
  const setupQuote=quoteSetupServiceSelection(setupRule,{selectedProductIds:setupProductIds,equipment:pricedLines.map(line=>{const item=inventory!.find(row=>row.id===line.inventoryItemId)!;return {inventoryItemId:item.id,category:String(item.category??""),quantity:line.quantity};})});
  if(setupProductIds.length&&!setupQuote.selected)throw new Error("Setup and teardown is unavailable for the selected rentals.");
  const overrideMinimumTotal=text(form,"overrideMinimumTotal")==="true";
  const deliveryRule=await assistedDeliveryRule(db,business.id,inventory??[],pricedLines,[],
   rentalLines.reduce((sum,line)=>sum+line.amountCents,0),city,deliveryQuote?.distanceMiles,overrideMinimumTotal);
  if(!deliveryRule.eligible)throw new Error(deliveryRule.message);
  const discount=assistedMoneyCents(text(form,"discount")),delivery=deliveryRule.feeCents??resolveAssistedDeliveryAmount(deliveryQuote,()=>assistedMoneyCents(text(form,"delivery")));
  const setupClassification=setupQuote.selected?resolveStripeTaxClassification({component:"Setup and teardown",taxable:tax.setupClassification.taxable,defaultTaxable:tax.settings.defaultInvoiceItemTaxable,serviceTaxCode:tax.setupClassification.taxCode,serviceDefaultTaxCode:tax.defaultServiceTaxCode,automaticTax:tax.settings.taxEnabled&&tax.settings.calculationMethod==="automatic"&&!exempt,requireServiceCode:true}):null;
  const setupTaxLines=setupQuote.selected&&setupClassification?[...setupQuote.selectedProducts.map(product=>({id:`rental_setup_service:product:${product.inventoryItemId}`,amountCents:product.quantity*product.unitRateCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true})),...(setupQuote.minimumChargeAdjustmentCents?[{id:"rental_setup_service:minimum",amountCents:setupQuote.minimumChargeAdjustmentCents,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true}]:[])]:[];
  const deliveryClassification=resolveStripeTaxClassification({component:"Delivery",taxable:deliverySettings?.delivery_taxable??false,defaultTaxable:tax.settings.defaultInvoiceItemTaxable,deliveryDefaultTaxCode:tax.defaultDeliveryTaxCode,automaticTax:tax.settings.taxEnabled&&tax.settings.calculationMethod==="automatic"&&!exempt&&delivery>0});
  const calculated=await calculateBookingTax({lines:[...rentalLines,...addonLines,...setupTaxLines],discountCents:discount,delivery:{id:"delivery",amountCents:delivery,taxable:deliveryClassification.taxable,taxCode:deliveryClassification.taxCode},settings:tax.settings,exempt,depositPercent:Number(settings?.rental_deposit_percent??25)},tax.provider);
  const setupAcceptedLines=calculated.snapshot.lines.filter(line=>line.id.startsWith("rental_setup_service:"));
  const setupPrincipalCents=setupAcceptedLines.reduce((sum,line)=>sum+line.amountCents,0),setupTaxCents=setupAcceptedLines.reduce((sum,line)=>sum+line.taxCents,0);
  const configuredDepositPercent=Math.max(0,Math.min(100,Number(settings?.rental_deposit_percent??25)));
  const depositBasis=configuredDepositPercent>=100?calculated.totalCents:Math.max(0,calculated.totalCents-calculated.taxCents-setupPrincipalCents+((tax.settings.displayMode==="inclusive")?setupTaxCents:0));
  const authoritativeDeposit=Math.round(depositBasis*configuredDepositPercent/100);
  const deposit=text(form,"overrideDeposit")==="true"?assistedMoneyCents(text(form,"deposit")):authoritativeDeposit;
  zeroTotal=calculated.totalCents===0;
  if(discount!==calculated.discountCents||deposit>calculated.totalCents||(!zeroTotal&&deposit<=0))throw new Error("Check the discount and deposit amounts before continuing.");
  const {snapshot,...totals}=calculated;
  if(overrideMinimumTotal)(snapshot as any).staffFurnitureMinimumOverride=true;
  if(setupQuote.selected&&setupRule)(snapshot as any).setupService=setupServiceSelectionSnapshot(setupRule,setupQuote);
  const fingerprint=createHash("sha256").update(JSON.stringify({date,first,last,email,phone,address,city,zip,customerId,bundleId:selectedPackage?.card.id??null,pricedDirect,pricedPackage,pricedLines,staffAddons,setupProductIds,subtotalOverride,overrideMinimumTotal,totals,deposit,settings:snapshot.settings,exempt,lines:snapshot.lines.map(line=>Object.fromEntries(Object.entries(line).filter(([key])=>key!=="providerDetails")))})).digest("hex");
  if(financialAccess&&text(form,"reviewedQuote")!==fingerprint)return {quote:{fingerprint,subtotalCents:totals.subtotalCents,taxCents:totals.taxCents,totalCents:totals.totalCents,depositCents:deposit,remainingBalanceCents:totals.totalCents-deposit}};
  if(!financialAccess&&zeroTotal)throw new Error("This booking requires office review.");
  const amounts={subtotal:totals.subtotalCents,discount,delivery,tax:totals.taxCents,deposit,staffAddons,subtotalOverride,taxSnapshot:bindTenantTaxLifecycle(snapshot,await loadTenantTaxEligibility(db,business.id)),setupService:setupQuote.selected&&setupRule?setupServiceSelectionSnapshot(setupRule,setupQuote):null,taxableSubtotalCents:totals.taxableSubtotalCents,quoteFingerprint:fingerprint};
  // The canonical rental reservation function predates phone-first assisted
  // bookings and requires an email. Supply a deterministic internal placeholder
  // only for that call, then immediately clear it from the customer record.
  // It is never exposed or used for email delivery.
  const emailWasOmitted=!email;
  const reservationEmail=email||`assisted-${requestKey}@no-email.servonas.invalid`;
  const allowance=await claimManualBookingAllowance(db,{businessId:business.id,requestKey,actorUserId:user.id});
  if(!allowance.allowed)throw new Error("The Starter plan’s monthly manual booking allowance has been reached. Upgrade to continue creating staff bookings.");
  const details={rentalDate:date,firstName:first,lastName:last,email:reservationEmail,phone,address,city,zip,...amounts,smsConsent:text(form,"smsConsent")==="true",smsDisclosure:webBookingSmsConsentDisclosure(business.name),smsDisclosureVersion:STAFF_BOOKING_SMS_CONSENT_VERSION};
  const {data,error}=await db.rpc("create_assisted_booking_with_confirmation_origin",{
   p_actor:user.id,
   p_business_id:business.id,p_request_key:requestKey,p_items:pricedLines,p_details:details,
   p_bundle_id:selectedPackage?.card.id??null,
   p_line_allocations:(allocatedLines??[]).map(line=>({inventoryItemId:line.inventoryItemId,lineTotalCents:line.lineTotalCents})),
   p_bundle_snapshot:selectedPackage?{id:selectedPackage.card.id,name:selectedPackage.card.name,description:selectedPackage.card.description,weekdayPriceCents:selectedPackage.card.weekdayCents,weekendPriceCents:selectedPackage.card.weekendCents,selectedPriceCents:packagePrice}:null,
   p_selection_snapshot:selectedPackage?{items:pricedLines.map(line=>({inventoryItemId:line.inventoryItemId,quantity:line.quantity})),source:"assisted_staff",packageItems:pricedPackage.map(({inventoryItemId,quantity})=>({inventoryItemId,quantity})),direct:pricedDirect}:null,
   p_package_price_cents:rentalPrice??null,p_creation_mode:creationMode,p_mobile_quote:null,
  });
  if(error){await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,failed:true});throw new Error(error.message);}
  created=Array.isArray(data)?data[0]:data;
  if(!created?.booking_id){await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,failed:true});throw new Error("Booking could not be created.");}
  await finalizeManualBookingAllowance(db,{usageId:allowance.usageId,bookingId:created.booking_id});
  if(zeroTotal)scheduleBookingPush();
  if(emailWasOmitted){
   const {data:createdBooking,error:bookingError}=await db.from("bookings").select("customer_id").eq("id",created.booking_id).eq("business_id",business.id).maybeSingle();
   if(bookingError||!createdBooking)throw new Error("Booking customer could not be updated.");
   const {error:customerError}=await db.from("customers").update({email:null}).eq("id",createdBooking.customer_id).eq("business_id",business.id).eq("email",reservationEmail);
   if(customerError)throw new Error("Booking customer could not be updated.");
  }
 }catch(error){return {error:!financialAccess?"Booking could not be created. Check availability and address, or contact the office.":error instanceof Error?error.message:"Booking could not be created."};}
 try{
  const jobId=await ensureRentalBookingJob(db,created.booking_id);
  if(creationMode==="create_only")return {url:`/app/${slug}/jobs?success=${encodeURIComponent(`Booking #${created.booking_number} created unpaid. No payment link or customer message was sent. Staff must arrange collection according to the booking terms.`)}`};
  if(zeroTotal){
   await sendRentalBookingConfirmationSms(created.booking_id,jobId);
   return {url:`/app/${slug}/jobs?success=${encodeURIComponent(`Booking #${created.booking_number} is confirmed.${text(form,"smsConsent")==="true"?" Confirmation text sent.":""}`)}`};
  }
  const request=await createRentalDepositPaymentRequest(created.booking_id);
  const holdMessage=request.expiresAt?`held until ${new Date(request.expiresAt).toLocaleString()}`:"kept open with no expiration";
  return {url:`/app/${slug}/jobs?success=${encodeURIComponent(`Booking #${created.booking_number} ${holdMessage}. Payment link ${request.smsSent?"sent by SMS":"created"}.`)}`};
 }catch{
  return {error:`Booking #${created.booking_number} is held, but its payment link could not be completed. Retry this form to continue the same booking, or open Jobs to review it.`};
 }
}
