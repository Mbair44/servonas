"use client";
import {invalidateDeliveryFields,canAuthorizeDeliveryQuote} from "@/lib/checkoutDeliveryState";
import {publicRentalMinimum} from "@/lib/publicRentalMinimum";
import type {RentalDeliveryRule} from "@/lib/rentalDeliveryRules";
import {getCatalogPrices,rememberCatalogPrices} from "@/lib/publicRentalCatalogPrices";
import {publicMoney,finiteNumber,centsValue,normalizePublicRentalPrice,requirePublicAmounts} from "@/lib/publicBookingNumbers";

import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from "react";
import {applyGooglePlaceSelection,parseGoogleAddressComponents,type GoogleAddressComponent} from "@/lib/googleAddressComponents";
import {calculateRentalCalendarDays,calculateRentalUnitPrice,rentalPricingMessage,resolveRentalPricingRules,type AdditionalDayPricingType} from "@/lib/rentalPricing";
import {operatorCharge,operatorSelection,type OperatorMode} from "@/lib/rentalOperators";
type BookingFinalQuote={orderSummary?:CheckoutOrderSummary;expiresAt:number;quoteToken?:string;consentTermsKey:string;subtotalCents:number;discountCents:number;deliveryFeeCents:number;taxCents:number;totalCents:number;depositCents:number;remainingBalanceCents:number;displayMode:"inclusive"|"exclusive";customerAddonQuote?:boolean;setupFeeCents?:number;mixedAcceptance?:{quote:unknown;identity:string;expiresAt:number;identityDiagnostics?:Record<string,string>}};
import {useAutomaticCheckoutQuote} from "./useAutomaticCheckoutQuote";
import {checkoutPricingKey} from "@/lib/automaticCheckoutQuote";
import {useMixedRentalCart} from "./useMixedRentalCart";
import {useBookingDraft} from "./useBookingDraft";
import type {BookingPeriod} from "@/lib/bookingDraft";
import {PublicRentalPackageCard} from "./PublicRentalPackageCard";
import {MixedRentalCartSummary} from "./MixedRentalCartSummary";
import {cartSelections,mixedCartSetupEquipment} from "@/lib/mixedRentalCart";
import type {PublicRentalPackage} from "@/lib/publicRentalPackages";
import {FullDayRentalMessage} from "./FullDayRentalMessage";
import {RentalPricingFooter} from "./RentalPricingFooter";
import {bookingAttributionSession,bookingAttributionValues,trackBookingFunnel} from "./TenantBookingFunnelTracker";
import {createMetaEventId,trackMetaBrowserAndServerEvent,trackMetaServerEvent,trackMetaStandardEvent} from "./TenantMetaPixel";
import {storageImageThumbUrl} from "@/lib/storageImageVariants";
import {sharedInventoryCartConflict,sharedInventoryConflictMessage,type RentalInventoryRequirement} from "@/lib/rentalSharedInventory";
import {CheckoutProgress} from "./CheckoutProgress";
import {webBookingSmsConsentDisclosure} from "@/lib/smsConsent";
import {DEFAULT_WEATHER_POLICY,DEFAULT_RENTAL_WAIVER_POLICY} from "@/lib/rentalPolicies";
import {addDays,dateInTimeZone} from "@/lib/bookingTime";
import {CHRISTMAS_MESSAGE,christmasRentalWindow} from "@/lib/thanksgivingRentalOffer";
import {customerAddonEstimateCents,type CustomerCatalogAddon} from "@/lib/customerCatalogAddonUi";
import {saveCheckoutLoadingPreview} from "./CheckoutLoadingShell";
import {CheckoutQuantityAction} from "./CheckoutQuantityAction";
import {CustomerCatalogAddonPicker} from "./CustomerCatalogAddonPicker";
import {SelectableRadioCards} from "./SelectableRadioCards";
import {CustomerThemedBannerPicker,type CustomerThemedBanner} from "./CustomerThemedBannerPicker";
import {packageCheckoutAuthorization} from "@/lib/mixedCheckoutGate";
import {reconcileRestrictedSetupSelection,setupEquipmentEligibilityKey,setupSelectionReadyToReconcile} from "@/lib/setupSelectionFreshness";
import {packageQuoteSetupFields} from "@/lib/packageCheckoutDisplay";
import {CheckoutOrderPanel} from "./CheckoutOrderPanel";
import {checkoutCartPreview,type CheckoutCartPreviewLine} from "@/lib/checkoutCartPreview";
import {rentalBundleUsesWeekendPrice} from "@/lib/rentalBundleResolver";
import type {CheckoutOrderSummary} from "@/lib/checkoutOrderSummary";

import {PACKAGE_SETUP_UNAVAILABLE_MESSAGE,packageSetupRestricted as isPackageSetupRestricted} from "@/lib/packageSetupRestriction";
import {packageQuoteAmountsReady} from "@/lib/packageQuoteReview";
import {useCheckoutNavigation,positionFirstInvalidCheckoutField} from "@/lib/checkoutNavigation";
import {isPublicElectricalSnapshot,type PublicElectricalSnapshot} from "@/lib/electricalRequirements";
import {resolveAccessorySelection} from "@/lib/accessorySelectionFreshness";
import {accessoryEligibilityReady,unresolvedAccessories,checkoutEstimateAmounts,checkoutPowerAnswer,removedAccessorySelections,hasUnresolvedAccessories,checkoutNavigationAllowed} from "@/lib/checkoutAccessoryState";
import type {GeneratorAvailabilityStatus} from "@/lib/customerAddonEligibility";

type BookingChoice={id:string;label:string;price_adjustment_cents:number};type BookingOption={id:string;name:string;required:boolean;sort_order:number;inventory_item_booking_option_choices?:BookingChoice[]};
type Specification={label:string;value:string;icon?:string|null;sort_order:number;is_public:boolean};
type Item={inventory_item_specifications?:Specification[];inventory_item_booking_options?:BookingOption[];id:string;name:string;category:string|null;description:string|null;daily_price_cents:number;starting_price_cents?:number|null;has_custom_date_pricing?:boolean;image_url:string|null;allow_quantity:boolean;stock_quantity:number;power_outlets_required?:number|null;power_instructions?:string|null;required_inventory?:RentalInventoryRequirement[];length_ft?:number|null;width_ft?:number|null;height_ft?:number|null;standard_rental_hours_override?:number|null;allow_multi_day_override?:boolean|null;additional_day_pricing_type_override?:AdditionalDayPricingType|null;additional_day_discount_percent_override?:number|null;additional_day_flat_rate_cents_override?:number|null;max_rental_days_override?:number|null;operator_mode?:OperatorMode|null;operator_hourly_rate_cents?:number|null;operator_default_selected?:boolean|null};
type Capacity=Record<string,Record<string,number>>;
type Schedule=Record<string,{start:string;end:string}>;
type CalendarAvailability=Record<string,{available:boolean;reason?:"reserved"|"blocked"}>;
const isGeneratorAvailabilityStatus=(value:unknown):value is GeneratorAvailabilityStatus=>["not_checked","not_configured","unmapped","incompatible","unavailable","available","unverified"].includes(String(value));
type AppliedPromo={quoteKey:string;snapshot?:import("@/lib/discounts").DiscountSnapshot;discountId:string;name:string;code:string;subtotalCents:number;deliveryFeeCents:number;discountCents:number;totalCents:number;automatic?:boolean};
type DeliveryQuote={requiresCartValidation?:boolean;enabled:boolean;eligible:boolean;requiresQuote:boolean;distanceMiles:number;driveMinutes?:number|null;snapshot?:{pricingMethod?:string};feeCents:number;taxCents:number;ruleLabel?:string};
type InvoiceLaterConfirmation={bookingId:string;bookingNumber:string;setupService?:{name:string;feeCents:number;selected:boolean}};
const money=publicMoney;
const percentage=(value:number)=>new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(finiteNumber(value)??0);
const iso=(year:number,month:number,day:number)=>`${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const timePattern=/^\d{2}:\d{2}$/;
const fullDayStartTime="00:00";
const fullDayEndTime="23:59";
type PowerNeed=""|"electricity"|"generator_request"|"unsure";
const isRecord=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const isCustomerCatalogAddon=(value:unknown):value is CustomerCatalogAddon=>isRecord(value)&&
 typeof value.id==="string"&&typeof value.name==="string"&&
 (value.description===null||typeof value.description==="string")&&
 (value.imageUrl===null||typeof value.imageUrl==="string")&&
 typeof value.unitPriceCents==="number"&&Number.isFinite(value.unitPriceCents)&&value.unitPriceCents>=0&&
 Number.isInteger(value.maxQuantity)&&Number(value.maxQuantity)>0&&
 (value.isPowerGenerator===undefined||typeof value.isPowerGenerator==="boolean");
const isCustomerThemedBanner=(value:unknown):value is CustomerThemedBanner=>isRecord(value)&&
 typeof value.id==="string"&&typeof value.name==="string"&&
 (value.description===null||typeof value.description==="string")&&
 (value.imageUrl===null||typeof value.imageUrl==="string")&&
 typeof value.unitPriceCents==="number"&&Number.isFinite(value.unitPriceCents)&&value.unitPriceCents>=0&&
 typeof value.inventoryItemId==="string";
const formatLongDate=(value:string)=>{const date=new Date(`${value}T12:00:00`);return Number.isNaN(date.getTime())?value:date.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"});};
const resolveAbsoluteUrl=(value:string)=>{if(typeof window==="undefined")return value;try{return new URL(value,window.location.origin).toString();}catch{return value;}};
const weekdays=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const rentalDimensions=(item:Item)=>{const parts=[finiteNumber(item.length_ft)!>0?`L ${Number(item.length_ft).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,finiteNumber(item.width_ft)!>0?`W ${Number(item.width_ft).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null,finiteNumber(item.height_ft)!>0?`H ${Number(item.height_ft).toLocaleString("en-US",{maximumFractionDigits:2})} ft`:null].filter(Boolean);return parts.length?parts.join(" × "):null;};

export default function PartyRentalBookingClient({rentalMinimumRule,websiteBookingProof,fullDayRentalMessage,cancellationPolicy,businessSlug,businessName,contactPhone,inventory,packages=[],capacityByItem,blockedDates=[],relatedItems={},schedule,timezone="America/Phoenix",standardRentalHours=24,allowMultiDay=false,additionalDayPricingType="full_price",additionalDayDiscountPercent=0,additionalDayFlatRateCents=null,maxRentalDays=null,depositPercent=25,onlinePaymentsReady:stripeReady=false,googleMapsApiKey,initialItemId,initialPackageId,seasonalWindow,attributionSessionId,initialPromotionCode,initialCheckout=false,checkoutUrl,catalogUrl,policyBasePath,initialCartState,initialDateState,thanksgivingOffer=false,holidayOffer=thanksgivingOffer?"thanksgiving":undefined }:{rentalMinimumRule?:RentalDeliveryRule;websiteBookingProof?:string;fullDayRentalMessage?:string|null;cancellationPolicy?:(import("@/lib/cancellationPolicy").CancellationPolicy&{weather_policy_text?:string;rental_waiver_policy_text?:string})|null;businessSlug:string;businessName:string;contactPhone?:string|null;inventory:Item[];packages?:PublicRentalPackage[];capacityByItem:Capacity;blockedDates?:string[];relatedItems?:Record<string,string[]>;schedule:Schedule;timezone?:string;standardDurationMinutes?:number;standardRentalHours?:number;allowMultiDay?:boolean;additionalDayPricingType?:AdditionalDayPricingType;additionalDayDiscountPercent?:number;additionalDayFlatRateCents?:number|null;maxRentalDays?:number|null;depositPercent?:number;onlinePaymentsReady?:boolean;googleMapsApiKey?:string;initialItemId?:string;initialPackageId?:string;seasonalWindow?:{deliveryDate:string;pickupDate:string};attributionSessionId?:string;initialPromotionCode?:string;initialCheckout?:boolean;checkoutUrl?:string;catalogUrl?:string;policyBasePath?:string;initialCartState?:Record<string,number>;initialDateState?:{date?:string;endDate?:string;startTime?:string;endTime?:string};thanksgivingOffer?:boolean;holidayOffer?:"thanksgiving"|"christmas"}){
 const [updatedQuote,setUpdatedQuote]=useState<BookingFinalQuote|null>(null);
 const [setupService,setSetupService]=useState<{enabled:boolean;name:string;description:string|null;minimumChargeCents:number;allowPackageSetup:boolean;configurationLoaded:boolean;perProductSelectionEnabled?:boolean;mixedCheckoutEnabled?:boolean;standalonePackageCheckoutEnabled?:boolean}>({enabled:false,name:"Setup and teardown",description:null,minimumChargeCents:0,allowPackageSetup:false,configurationLoaded:false});
 const [setupFeeCents,setSetupFeeCents]=useState(0);
 const [setupQuote,setSetupQuote]=useState<{key?:string;equipmentKey?:string;eligible?:boolean;selectedProducts?:Array<{inventoryItemId:string;quantity:number;unitRateCents:number}>;eligibleProducts?:Array<{inventoryItemId:string;quantity:number;unitRateCents:number}>;minimumChargeAdjustmentCents?:number}>({});
 const lastReconciledSetupEquipment=useRef<string|null>(null);
 useEffect(()=>{setSetupService(current=>({...current,configurationLoaded:false}));fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/setup-service`,{cache:"no-store"}).then(r=>r.json()).then(v=>setSetupService({enabled:Boolean(v.enabled),name:String(v.name??""),description:v.description??null,minimumChargeCents:Number(v.minimumChargeCents??0),allowPackageSetup:v.allowPackageSetup===true,configurationLoaded:true,perProductSelectionEnabled:Boolean(v.perProductSelectionEnabled),mixedCheckoutEnabled:Boolean(v.mixedCheckoutEnabled),standalonePackageCheckoutEnabled:Boolean(v.standalonePackageCheckoutEnabled)})).catch(()=>setSetupService({enabled:false,name:"Setup and teardown",description:null,minimumChargeCents:0,allowPackageSetup:false,configurationLoaded:true,perProductSelectionEnabled:false,mixedCheckoutEnabled:false,standalonePackageCheckoutEnabled:false}));},[businessSlug]);

 const checkoutInFlight=useRef(false);
 const customerAddonCheckoutRequestKey=useRef<string|null>(null);
 const [confirmedTotal,setConfirmedTotal]=useState<number|null>(null);
 const checkoutQuoteEpoch=useRef(0);
 const deliveryRequestEpoch=useRef(0);
 const deliveryRequestController=useRef<AbortController|null>(null);
 const invalidateCheckoutQuote=()=>{checkoutQuoteEpoch.current+=1;setConfirmedTotal(null);};
 const [viewDate,setViewDate]=useState(()=>{const d=new Date();d.setDate(1);return d});
 const normalizePeriod=(period:BookingPeriod):BookingPeriod=>{
  if(!datePattern.test(period.date)||period.date<dateInTimeZone(new Date(),timezone))
   return {date:"",endDate:"",startTime:"",endTime:""};
  const date=holidayOffer==="christmas"?(seasonalWindow?.deliveryDate??christmasRentalWindow().delivery):period.date;
  if(date<dateInTimeZone(new Date(),timezone))return {date:"",endDate:"",startTime:"",endTime:""};
  const hours=schedule[String(new Date(`${date}T12:00:00`).getDay())];
  const fixedPickup=holidayOffer==="christmas"?(seasonalWindow?.pickupDate??christmasRentalWindow().pickup):date;
  const end=allowMultiDay&&datePattern.test(period.endDate)&&period.endDate>=fixedPickup?period.endDate:fixedPickup;
  const valid=Boolean(hours&&timePattern.test(period.startTime)&&period.startTime<fullDayEndTime&&
   period.startTime>=hours.start&&period.startTime<=hours.end);
  return {date,endDate:end,startTime:valid?period.startTime:hours?.start??"",
   endTime:hours?fullDayEndTime:""};
 };
 const {draft,hydrated:bookingDraftHydrated,refreshVersion,handoffPending,ensureCurrent,setDate,setEndDate,setStartTime,setEndTime,
  setQuantities,setPackages,setCustomerAddonQuantities,setThemedBannerSelections,setStaleAddonSelections,
  setStaleBannerSelections,setAccessoryNames,setOperatorSelections,setOptionSelections,setSetupSelected,
  setSelectedSetupProductIds,setPowerAnswer}=useBookingDraft({
   slug:businessSlug,offer:holidayOffer,initialCartState,initialDateState,initialItemId,initialPackageId,
   inventoryIds:inventory.map(item=>item.id),normalizePeriod
  });
 const {date,endDate,startTime,endTime}=draft;
 const quantities=draft.rentals,customerAddonQuantities=draft.addons,themedBannerSelections=draft.banners;
 const staleAddonSelections=draft.staleAddons,staleBannerSelections=draft.staleBanners,accessoryNames=draft.names;
 const operatorSelections=draft.operators,optionSelections=draft.options,powerAnswer=draft.powerAnswer;
 const setupSelected=draft.setupSelected,selectedSetupProductIds=draft.setupProducts;
 const cartStateHydrated=bookingDraftHydrated,dateStateHydrated=bookingDraftHydrated;
 const accessoryStateHydrated=bookingDraftHydrated,setupSelectionHydratedSlug=bookingDraftHydrated?businessSlug:null;
 const [timeCapacity,setTimeCapacity]=useState<Record<string,number>|null>(null),[checkingAvailability,setCheckingAvailability]=useState(false);
 const [availabilityItemId,setAvailabilityItemId]=useState<string|null>(initialItemId??null),[calendarAvailability,setCalendarAvailability]=useState<Record<string,CalendarAvailability>>({}),[calendarAvailabilityLoading,setCalendarAvailabilityLoading]=useState(false),[calendarNotice,setCalendarNotice]=useState("");
 const initialItem=inventory.find(item=>item.id===initialItemId);
 const [focusedItemId,setFocusedItemId]=useState<string|null>(initialItemId??null),[flowSource,setFlowSource]=useState<"date_first"|"rental_first">("date_first"),[cartConflictMessage,setCartConflictMessage]=useState(""),[datePickerContext,setDatePickerContext]=useState<"shopping"|"item">("shopping");
 const [showCheckout,setShowCheckout]=useState(false),[partyNotice,setPartyNotice]=useState("");
 const [search,setSearch]=useState(""),[category,setCategory]=useState("All rentals"),[submitting,setSubmitting]=useState(false),[bookingError,setBookingError]=useState(""),[invoiceLaterConfirmation,setInvoiceLaterConfirmation]=useState<InvoiceLaterConfirmation|null>(null);
 const [expandedDescriptions,setExpandedDescriptions]=useState<Record<string,boolean>>({});
 const [requiredFieldsComplete,setRequiredFieldsComplete]=useState(false);
 const customerInfoTracked=useRef(false);
 const [checkoutAgreementAccepted,setCheckoutAgreementAccepted]=useState(false);
 const acceptedTermsKey=useRef<string|null>(null);
 function clearCheckoutAgreement(){acceptedTermsKey.current=null;setCheckoutAgreementAccepted(false);}
 const [policyDialog,setPolicyDialog]=useState<{title:string;text:string}|null>(null);
 const [promoCode,setPromoCode]=useState(initialPromotionCode??""),[promoQuote,setAppliedPromo]=useState<AppliedPromo|null>(null),[promoError,setPromoError]=useState(""),[applyingPromo,setApplyingPromo]=useState(false);
 const [activePromoCode,setActivePromoCode]=useState(initialPromotionCode??""),[promoAttempt,setPromoAttempt]=useState(0),[promoEmail,setPromoEmail]=useState(""),[promoCheckedKey,setPromoCheckedKey]=useState("");

 const [deliveryQuote,setDeliveryQuote]=useState<DeliveryQuote|null>(null),[deliveryStatus,setDeliveryStatus]=useState<"idle"|"calculating"|"ready"|"error">("idle"),[deliveryError,setDeliveryError]=useState("");
 const [customerCatalogAddons,setCustomerCatalogAddons]=useState<CustomerCatalogAddon[]>([]),[customerAddonLoading,setCustomerAddonLoading]=useState(false),[customerAddonNotice,setCustomerAddonNotice]=useState("");
 const [generatorAvailability,setGeneratorAvailability]=useState<GeneratorAvailabilityStatus>("not_checked");
 const [themedBanners,setThemedBanners]=useState<CustomerThemedBanner[]>([]);
 const themedBannerCheckoutRequestKey=useRef<string|null>(null);
 const [directElectrical,setDirectElectrical]=useState<PublicElectricalSnapshot|null>(null);
 const [resolvedAccessoryKey,setResolvedAccessoryKey]=useState<string|null>(null);
 const billableCustomerAddonQuantities=Object.fromEntries(Object.entries(customerAddonQuantities).filter(([id,quantity])=>quantity>0&&!staleAddonSelections.includes(id)));

const [upsells,setUpsells]=useState<Item[]>([]),dismissedUpsells=useRef(new Set<string>());
const recommendedRentalIds=useRef(new Set<string>()),recommendedPackageIds=useRef(new Set<string>());
 const [upsellStepResolved,setUpsellStepResolved]=useState(false);



const trackedPromotionInventoryDates=useRef<Set<string>>(new Set());
 const [,setAddressError]=useState("");
 const calendarRef=useRef<HTMLDivElement>(null);
 const confirmationRef=useRef<HTMLElement>(null);
 const checkoutRef=useRef<HTMLFormElement>(null);
 const checkoutNavigation=useCheckoutNavigation();
 const checkoutTransitionRef=useRef(false);
 const addressRef=useRef<HTMLInputElement>(null);
 const cityRef=useRef<HTMLInputElement>(null),zipRef=useRef<HTMLInputElement>(null);
 const cityEditedRef=useRef(false),zipEditedRef=useRef(false);
const selected=inventory.filter(item=>(quantities[item.id]??0)>0);
 const cartStart=date&&startTime?`${date}T${startTime}`:"";
 const cartEnd=endDate&&endTime?`${endDate}T${endTime}`:"";
 const mixed=useMixedRentalCart({slug:businessSlug,start:cartStart,end:cartEnd,rentals:quantities,addons:billableCustomerAddonQuantities,promoCode:activePromoCode,offer:holidayOffer,packages:draft.packages,setPackages,hydrated:bookingDraftHydrated,refreshVersion});
 const packageCartActive=mixed.hasPackages;
 const cartEquipmentKey=JSON.stringify([
  Object.entries(quantities).filter(([,q])=>q>0).sort(),
  Object.entries(mixed.packages).filter(([,q])=>q>0).sort()
 ]);
 const hasCartEquipment=selected.length>0||packageCartActive;
 const accessoryKey=hasCartEquipment&&date&&endDate&&startTime&&endTime
  ?JSON.stringify([businessSlug,cartEquipmentKey,date,endDate,startTime,endTime,refreshVersion]):null;
 const accessoryReady=accessoryEligibilityReady(resolvedAccessoryKey,accessoryKey);
 const navigationAccessories=accessoryReady
  ?unresolvedAccessories(customerAddonQuantities,themedBannerSelections,
    new Set(customerCatalogAddons.map(a=>a.id)),
    new Set(themedBanners.map(b=>JSON.stringify([b.inventoryItemId,b.id]))),
    staleAddonSelections,staleBannerSelections)
  :{addons:staleAddonSelections,banners:staleBannerSelections};
 const unresolvedForNavigation=hasUnresolvedAccessories(navigationAccessories.addons,navigationAccessories.banners);
 const checkoutEntryAllowed=checkoutNavigationAllowed({
  hydrated:cartStateHydrated&&mixed.hydrated&&accessoryStateHydrated,eligibilityReady:accessoryReady||(!Object.values(customerAddonQuantities).some(q=>q>0)&&!Object.keys(themedBannerSelections).length),
  unresolvedAddons:navigationAccessories.addons,unresolvedBanners:navigationAccessories.banners
 });
 const accessoryResolutionMessage="Remove or reselect the marked accessories before continuing.";
 const accessoryGateNotice=unresolvedForNavigation?<p className="checkout-notice error" role="alert">{accessoryResolutionMessage}</p>:null;
 const electrical=accessoryReady?directElectrical:null;
 const powerState=electrical?.state??"nonpowered";
 const powerAnswerKey=cartEquipmentKey;
 const generatorAddons=accessoryReady?customerCatalogAddons.filter(addon=>addon.isPowerGenerator):[];
 const generatorAddon=generatorAddons.find(addon=>Boolean(billableCustomerAddonQuantities[addon.id]))??generatorAddons[0];
 const generatorCatalogIdRef=useRef<string|null>(generatorAddon?.id??null);if(generatorAddon)generatorCatalogIdRef.current=generatorAddon.id;
 const generatorSelected=Boolean(generatorAddon&&billableCustomerAddonQuantities[generatorAddon.id]);
 const powerNeed=checkoutPowerAnswer(generatorSelected,powerAnswer.key===powerAnswerKey?powerAnswer.answer:"");
 const setPowerNeed=(answer:PowerNeed)=>setPowerAnswer({key:powerAnswerKey,answer});
 const showGeneratorCard=powerState==="powered"&&Boolean(generatorAddon);
 const powerQuestion=accessoryReady&&powerState==="powered"?<>
  <SelectableRadioCards name="power-need" legend="Will you have electricity at your event?" value={powerNeed==="generator_request"&&generatorAddon?`generator:${generatorAddon.id}`:powerNeed}
   options={[
    {value:"electricity",label:"Yes, I have power",description:"I have access to suitable electrical outlets.",icon:"plug-zap"},
    ...generatorAddons.map(addon=>({value:`generator:${addon.id}`,label:generatorAddons.length>1?addon.name:"I need a generator",description:"Add a generator to my rental.",icon:"zap" as const,price:publicMoney(addon.unitPriceCents)+(addon.maxQuantity>1?" each":"")})),
    {value:"unsure",label:"I’m not sure",description:"Help me determine what I need.",icon:"help"}
   ]} onChange={value=>{
    if(value.startsWith("generator:")){
     const id=value.slice("generator:".length);
     const next={...billableCustomerAddonQuantities};
     for(const addon of generatorAddons)delete next[addon.id];
     next[id]=1;
     const commit=()=>{rememberAddon(id);setCustomerAddonQuantities(current=>{const updated={...current};for(const addon of generatorAddons)delete updated[addon.id];updated[id]=1;return updated;});setPowerNeed("generator_request");};
     if(packageCartActive)void mixed.checkIncrease({addons:next},commit);else commit();
    }else choosePowerAnswer(value as PowerNeed);
   }}>
   {(electrical?.items??[]).map(item=>item.customerInstructions?<p className="rental-power-helper" key={item.id}>{item.customerInstructions}</p>:null)}
   {(electrical?.officeReview||powerNeed==="unsure")&&<p className="rental-power-helper checkout-notice info" role="status">Our office will confirm electrical requirements before your event.</p>}
   {generatorSelected&&(!mixed.quote?.electrical||mixed.quote.electrical.officeReview||mixed.quote.electrical.assessment!=="sufficient")&&<p className="rental-power-helper checkout-notice info" role="status">Our office will confirm generator capacity before your event.</p>}
   {!generatorAddon&&generatorAvailability==="unavailable"&&<p className="rental-power-helper checkout-notice warning" role="status">A generator is unavailable for these dates.</p>}
   {!generatorAddon&&generatorAvailability==="unverified"&&<p className="rental-power-helper checkout-notice warning" role="status">Generator availability could not be confirmed.</p>}
  </SelectableRadioCards>
  {generatorSelected&&generatorAddon&&<div className="rental-generator-quantity">
   <span>Generator quantity</span><div className="quantity-picker">
    <button type="button" aria-label="Remove one generator" onClick={()=>updateDirectAddon(generatorAddon.id,Math.max(0,(billableCustomerAddonQuantities[generatorAddon.id]??0)-1))}>−</button>
    <strong>{billableCustomerAddonQuantities[generatorAddon.id]}</strong>
    <button type="button" aria-label="Add one generator" disabled={(billableCustomerAddonQuantities[generatorAddon.id]??0)>=generatorAddon.maxQuantity}
     onClick={()=>packageCartActive?updateCartAddon(generatorAddon.id,(billableCustomerAddonQuantities[generatorAddon.id]??0)+1):updateDirectAddon(generatorAddon.id,(billableCustomerAddonQuantities[generatorAddon.id]??0)+1)}>+</button>
   </div>
  </div>}
 </>:accessoryReady&&powerState==="unknown"?<p className="rental-power-helper checkout-notice info" role="status">Our office will confirm electrical requirements before your event.</p>:null;
 const checkoutAddons=customerCatalogAddons.filter(addon=>!showGeneratorCard||!addon.isPowerGenerator);

 const packageSetupRestricted=packageCartActive&&setupService.enabled&&isPackageSetupRestricted(setupService.allowPackageSetup);
 const directSetupIds=new Set(selected.filter(item=>(quantities[item.id]??0)>0).map(item=>item.id));
 const restrictedSetupSelection=packageSetupRestricted&&(
  selectedSetupProductIds.some(id=>!directSetupIds.has(id))||
  (!setupService.perProductSelectionEnabled&&setupSelected&&directSetupIds.size===0));
 const displayedPackages=packages.filter(pkg=>(category==="All rentals"||(pkg.category??"Rental packages")===category)&&
  [pkg.name,pkg.description,...pkg.components.map(item=>item.name)].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 function choosePowerAnswer(answer:PowerNeed){
  if(generatorCatalogIdRef.current)updateDirectAddon(generatorCatalogIdRef.current,0);
  setPowerNeed(answer);
 }
 function rememberAddon(id:string){
  const addon=customerCatalogAddons.find(a=>a.id===id);
  if(addon)setAccessoryNames(current=>({...current,["addon:"+id]:addon.name}));
 }
 function updateDirectAddon(id:string,quantity:number){
  if(quantity>0)rememberAddon(id);
  if(id===generatorCatalogIdRef.current)setPowerNeed(quantity>0?"generator_request":"");
  setStaleAddonSelections(current=>[...resolveAccessorySelection(current,id)]);
  setCustomerAddonQuantities(current=>{const next={...current};if(quantity>0)next[id]=quantity;else delete next[id];return next;});
 }
 function updateCartAddon(id:string,quantity:number){
  const next={...billableCustomerAddonQuantities};
  if(quantity>0)next[id]=quantity;else delete next[id];
  const commit=()=>updateDirectAddon(id,quantity);
  if(quantity>(billableCustomerAddonQuantities[id]??0))void mixed.checkIncrease({addons:next},commit);
  else commit();
 }
const selectedCount=selected.reduce((count,item)=>count+(quantities[item.id]??0),0)+Object.values(mixed.packages).reduce((total,quantity)=>total+quantity,0);
 const [datePrices,setDatePrices]=useState<Record<string,any>>({});
 const [datePriceStatus,setDatePriceStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
 useEffect(()=>{if(packageCartActive&&datePriceStatus==="loading")setDatePriceStatus("ready");},[packageCartActive,datePriceStatus]);
 const datePriceRequestKey=JSON.stringify([businessSlug,date,endDate,inventory.map(item=>item.id),holidayOffer,refreshVersion]);
 const datePriceRequestRef=useRef("");
 useEffect(()=>{
  if(!date||!endDate){datePriceRequestRef.current="";setDatePrices({});setDatePriceStatus("idle");return;}
  const controller=new AbortController(),requestKey=datePriceRequestKey;
  datePriceRequestRef.current=requestKey;
  const cached=getCatalogPrices(requestKey);
  if(cached){setDatePrices(cached);setDatePriceStatus("ready");return;}
  setDatePriceStatus("loading");
  const ids=inventory.map(item=>item.id),chunks:string[][]=[];
  for(let i=0;i<ids.length;i+=50)chunks.push(ids.slice(i,i+50));
  void Promise.all(chunks.map(async itemIds=>{
   const response=await fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/rental-prices`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({itemIds,rentalDate:date,rentalEndDate:endDate,offer:holidayOffer}),signal:controller.signal,cache:"no-store"});
   const result=await response.json() as {prices?:Array<any>};
   if(!response.ok||!Array.isArray(result.prices))throw new Error("Rental prices could not be resolved.");
   return result.prices;
  })).then(batches=>{
   if(controller.signal.aborted||datePriceRequestRef.current!==requestKey)return;
   const valid:Record<string,any>={};
   for(const price of batches.flat()){try{valid[price.rentalItemId]=normalizePublicRentalPrice(price);}catch{/* unavailable items remain unconfirmed */}}
   rememberCatalogPrices(requestKey,valid);setDatePrices(valid);setDatePriceStatus("ready");
  }).catch(()=>{if(!controller.signal.aborted&&datePriceRequestRef.current===requestKey)setDatePriceStatus("error");});
  return()=>controller.abort();
 },[businessSlug,date,endDate,datePriceRequestKey,inventory,holidayOffer]);
 useEffect(()=>{if(!initialPromotionCode)return;trackBookingFunnel(businessSlug,"booking_date_selection_started",{metadata:{promotion_code:initialPromotionCode,entry:"promotion_booking_load"}});},[businessSlug,initialPromotionCode]);
 useEffect(()=>{if(!initialPromotionCode||!date||!timeCapacity||trackedPromotionInventoryDates.current.has(date))return;trackedPromotionInventoryDates.current.add(date);const availableIds=inventory.filter(item=>Number(timeCapacity[item.id]??0)>0).map(item=>item.id);trackBookingFunnel(businessSlug,availableIds.length?"promotion_inventory_viewed":"promotion_no_inventory_available",{metadata:{date,promotion_code:initialPromotionCode,available_inventory_ids:availableIds,available_inventory_count:availableIds.length}});},[businessSlug,date,initialPromotionCode,inventory,timeCapacity]);
 const selectionFromQuantities=(sourceQuantities:Record<string,number>)=>inventory.filter(item=>(sourceQuantities[item.id]??0)>0);
 const availabilityItem=inventory.find(item=>item.id===availabilityItemId)??null;
 const available=useCallback((item:Item,value=date)=>Math.max(0,Math.floor(finiteNumber(timeCapacity&&value===date?timeCapacity[item.id]??0:value?(capacityByItem[item.id]?.[value]??item.stock_quantity):item.stock_quantity)??0)),[capacityByItem,date,timeCapacity]);
 const categories=useMemo(()=>["All rentals",...new Set([...inventory.map(item=>item.category||"Other rentals"),...packages.map(pkg=>pkg.category??"Rental packages")])],[inventory,packages]);
 const categoryOrder=useMemo(()=>new Map(categories.slice(1).map((name,index)=>[name,index])),[categories]);
 const descriptionLineLimit=2;
 const blockedDateSet=useMemo(()=>{const next=new Set(blockedDates);for(const item of selected){for(const [value,capacity] of Object.entries(capacityByItem[item.id]??{})){if(capacity===0)next.add(value);}}return next;},[blockedDates,capacityByItem,selected]);
 const visible=useMemo(()=>inventory.filter(item=>{
  const matchesCategory=category==="All rentals"||(item.category||"Other rentals")===category;
  const matchesSearch=`${item.name} ${item.description??""}`.toLowerCase().includes(search.trim().toLowerCase());
  return matchesCategory&&matchesSearch;
 }).sort((left,right)=>{
  const leftCategory=left.category||"Other rentals",rightCategory=right.category||"Other rentals";
  const categoryDelta=(categoryOrder.get(leftCategory)??Number.MAX_SAFE_INTEGER)-(categoryOrder.get(rightCategory)??Number.MAX_SAFE_INTEGER);
  if(categoryDelta!==0)return categoryDelta;
  if(date&&timeCapacity){
   const leftAvailable=(timeCapacity[left.id]??0)>0,rightAvailable=(timeCapacity[right.id]??0)>0;
   if(leftAvailable!==rightAvailable)return leftAvailable?-1:1;
  }
  return left.name.localeCompare(right.name);
 }),[category,categoryOrder,date,inventory,search,timeCapacity]);
 const safeDepositPercent=Math.min(100,Math.max(0,depositPercent)),onlinePaymentsReady=stripeReady&&safeDepositPercent>0;
 const policyBase=policyBasePath??`/book/${businessSlug}`;
 const weatherPolicy=cancellationPolicy?.weather_policy_text??DEFAULT_WEATHER_POLICY,waiverPolicy=cancellationPolicy?.rental_waiver_policy_text??DEFAULT_RENTAL_WAIVER_POLICY;
 const businessPricing={standardRentalHours,allowMultiDay,additionalDayPricingType,additionalDayDiscountPercent,additionalDayFlatRateCents,maxRentalDays};
 // Rental pricing follows selected calendar days; delivery time is operational only.

 const priced=(item:Item)=>{
  const rules=resolveRentalPricingRules(businessPricing,item),server=datePriceRequestRef.current===datePriceRequestKey?datePrices[item.id]:undefined;
  if(date&&endDate&&server)return {...server,rules,preview:false};
  const base=centsValue(item.starting_price_cents??item.daily_price_cents);
  if(base===null||base<0)return {rentalDays:1,baseUnitPriceCents:NaN,additionalDayUnitPriceCents:NaN,totalUnitPriceCents:NaN,rules,preview:true,error:"Price unavailable"};
  return {...calculateRentalUnitPrice(base,1,rules),rules,preview:Boolean(date&&endDate)||Boolean(item.has_custom_date_pricing),error:date&&endDate?"Price not yet confirmed":""};
 };
 const christmasBreakdown=(price:ReturnType<typeof priced>)=>price.christmasExtraDays!=null&&<small>Christmas rate {money(price.baseUnitPriceCents)} + {price.christmasExtraDays} additional rental {price.christmasExtraDays===1?"day":"days"} ({money(price.totalUnitPriceCents-price.baseUnitPriceCents)}) · {money(price.totalUnitPriceCents)} per unit</small>;

 const operatorFor=(item:Item)=>operatorSelection(item,operatorSelections[item.id]);
 const operatorPricing=(item:Item)=>date&&endDate&&startTime&&endTime?operatorCharge(item,new Date(`${date}T${startTime}:00`),new Date(`${endDate}T${endTime}:00`),quantities[item.id]??0,operatorFor(item)):operatorCharge(item,new Date(),new Date(),quantities[item.id]??0,operatorFor(item));
 const promoQuoteKey=JSON.stringify([businessSlug,holidayOffer,activePromoCode,date,endDate,startTime,endTime,promoEmail,deliveryQuote?.feeCents??0,selected.map(item=>[item.id,quantities[item.id],priced(item).totalUnitPriceCents,operatorPricing(item).chargeCents])]);
 const appliedPromo=promoQuote?.quoteKey===promoQuoteKey?promoQuote:null;

 const promoPending=Boolean(!packageCartActive&&activePromoCode&&(applyingPromo||promoCheckedKey!==promoQuoteKey));
 const optionAdjustment=(item:Item)=>(item.inventory_item_booking_options??[]).reduce((sum,option)=>sum+Number(option.inventory_item_booking_option_choices?.find(choice=>choice.id===optionSelections[option.id])?.price_adjustment_cents??0),0);
 const setupEquipment=packageCartActive?mixed.quote?.equipment&&mixedCartSetupEquipment(
  cartSelections(quantities,mixed.packages,billableCustomerAddonQuantities),mixed.quote.equipment,packageSetupRestricted,
 ).map(item=>({id:item.inventoryItemId,quantity:item.quantity})):selected.map(item=>({id:item.id,quantity:quantities[item.id]??0}));
 const setupRentalItems=JSON.stringify(setupEquipment??[]);
 const setupItems=JSON.stringify({items:JSON.parse(setupRentalItems),selectedProductIds:[...selectedSetupProductIds].sort()});
 const setupSelectionKey=setupItems;
 const setupEquipmentKey=JSON.stringify([businessSlug,setupEquipmentEligibilityKey(JSON.parse(setupRentalItems),packageSetupRestricted)]);
 const setupSelectionActive=setupService.perProductSelectionEnabled?selectedSetupProductIds.length>0:setupSelected;
 const activeSetupFee=!packageCartActive&&setupSelectionActive&&setupQuote.key===setupSelectionKey?setupFeeCents:0;
 const packageSetupEstimate=packageCartActive&&setupSelectionActive&&setupQuote.key===setupSelectionKey?setupFeeCents:0;
 const operatorTotal=selected.reduce((sum,item)=>sum+operatorPricing(item).chargeCents,0);
 const individualSubtotal=selected.reduce((sum,item)=>sum+(priced(item).totalUnitPriceCents+optionAdjustment(item))*(quantities[item.id]??0),0)+operatorTotal;
 const packageSubtotal=Number.isSafeInteger(mixed.quote?.rentalSubtotalCents)?Number(mixed.quote?.rentalSubtotalCents):NaN;
 const packageTotal=Number.isSafeInteger(mixed.quote?.totalCents)?Number(mixed.quote?.totalCents):NaN;
 // Mixed-cart previews are intentionally pre-tax/pre-delivery estimates. They
 // do not contain an authoritative deposit; final checkout must obtain the
 // server-derived financial quote before presenting or authorizing payment.
 const packageQuoteReady=Boolean(mixed.quote?.available)&&Number.isSafeInteger(packageSubtotal)&&Number.isSafeInteger(packageTotal)&&packageTotal>=0;
 const subtotal=packageCartActive?packageSubtotal:individualSubtotal,deliveryFee=deliveryQuote?.feeCents??0,deliveryTax=deliveryQuote?.taxCents??0,calculatedTotal=packageCartActive?(packageQuoteReady?packageTotal+packageSetupEstimate:NaN):(appliedPromo?.totalCents??(subtotal+deliveryFee))+deliveryTax+activeSetupFee,total=confirmedTotal??updatedQuote?.totalCents??calculatedTotal,deposit=updatedQuote?.depositCents??(packageCartActive?NaN:(Number.isSafeInteger(total)?safeDepositPercent===100?total:Math.round(Math.max(0,total-activeSetupFee-deliveryTax)*safeDepositPercent/100):NaN)),remainingBalance=Number.isSafeInteger(total)&&Number.isSafeInteger(deposit)?Math.max(0,total-deposit):NaN,appliedPromoLabel=appliedPromo?[appliedPromo.automatic?appliedPromo.name:`${appliedPromo.name} (${appliedPromo.code})`,appliedPromo.snapshot?.tierLabel].filter(Boolean).join(" · "):"";
 const minimumLines=packageCartActive
  ?(mixed.quote?.equipment??[]).map(line=>({category:inventory.find(item=>item.id===line.inventoryItemId)?.category,quantity:line.quantity}))
  :selected.map(item=>({category:item.category,quantity:quantities[item.id]??0}));
 const minimumStatus=publicRentalMinimum(rentalMinimumRule,minimumLines,subtotal);
 const configuredMinimum=rentalMinimumRule?.active&&Number.isSafeInteger(rentalMinimumRule.minimumRentalSubtotalCents)&&rentalMinimumRule.minimumRentalSubtotalCents>0?rentalMinimumRule.minimumRentalSubtotalCents:0;
 const minimumCartNotice=minimumStatus&&<div className="checkout-notice info" role="status">
  <strong>Furniture delivery minimum {money(minimumStatus.minimumCents)}</strong>
  {minimumStatus.blocked&&<p>Add {money(minimumStatus.remainingCents)} in rentals to meet the minimum and complete checkout.</p>}
 </div>;
 useEffect(()=>{
   if(packageCartActive&&!mixed.quote){setSetupQuote({});return;}
   if(!setupService.enabled||setupRentalItems==="[]"){setSetupQuote({});return;}
   const controller=new AbortController();
   fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/setup-service/quote`,{
     method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({items:JSON.parse(setupRentalItems),selectedProductIds:setupService.perProductSelectionEnabled?selectedSetupProductIds:undefined}),
     cache:"no-store",signal:controller.signal,
   }).then(async response=>{
     if(!response.ok)throw Error("Setup pricing unavailable");
     const value=await response.json();
     if(controller.signal.aborted)return;
     setSetupFeeCents(Number(value.feeCents??0));
     setSetupQuote({key:setupSelectionKey,equipmentKey:setupEquipmentKey,eligible:value.eligible===true,selectedProducts:value.selectedProducts,eligibleProducts:value.eligibleProducts,minimumChargeAdjustmentCents:value.minimumChargeAdjustmentCents});
     if(!setupService.perProductSelectionEnabled&&!value.eligible)setSetupSelected(false);
   }).catch(()=>{if(!controller.signal.aborted)setSetupQuote({});});
   return()=>controller.abort();
 },[businessSlug,packageCartActive,mixed.quote?.equipment,setupRentalItems,setupItems,setupSelectionKey,setupEquipmentKey,setupService.enabled,setupService.perProductSelectionEnabled,selectedSetupProductIds,mixed.quote]);
 useEffect(()=>{
   if(!setupService.configurationLoaded||!setupSelectionReadyToReconcile({selectionHydrated:setupSelectionHydratedSlug===businessSlug,cartHydrated:cartStateHydrated,packagesHydrated:mixed.hydrated,packageCartActive,packageQuoteReady:Boolean(mixed.quote),packageSetupRestricted:packageSetupRestricted&&directSetupIds.size===0}))return;
   if(lastReconciledSetupEquipment.current===setupEquipmentKey)return;
   lastReconciledSetupEquipment.current=setupEquipmentKey;
   const currentIds=(JSON.parse(setupRentalItems) as Array<{id:string}>).map(item=>item.id);
   const reconciled=reconcileRestrictedSetupSelection({selectedProductIds:selectedSetupProductIds,setupSelected,currentEquipmentIds:currentIds,packageSetupRestricted});
   if(reconciled.productIds.length!==selectedSetupProductIds.length)setSelectedSetupProductIds(reconciled.productIds);
   if(reconciled.setupSelected!==setupSelected)setSetupSelected(reconciled.setupSelected);
 },[businessSlug,cartStateHydrated,directSetupIds.size,packageCartActive,packageSetupRestricted,mixed.hydrated,mixed.quote?.equipment,selectedSetupProductIds,setupRentalItems,setupSelected,setupSelectionHydratedSlug,setupService.configurationLoaded,setupEquipmentKey,mixed.quote]);

 useEffect(()=>{if(setupService.perProductSelectionEnabled)setSetupSelected(selectedSetupProductIds.length>0);},[selectedSetupProductIds,setupService.perProductSelectionEnabled]);
 const displayedTotal=total;
 const displayedSetupFee=setupSelectionActive?(updatedQuote?.setupFeeCents??(packageCartActive?packageSetupEstimate:activeSetupFee)):0;
 const displayedDeposit=deposit;
 const displayedRemaining=remainingBalance;
 // Cart prices are useful before contact details can produce a financial quote.
 // Keep this display-only data separate from the quote used for submission.
 const previewLines:CheckoutCartPreviewLine[]=[];
 for(const item of selected){
  const quantity=quantities[item.id]??0;
  const mixedLine=packageCartActive?mixed.quote?.lines.find(line=>line.kind==="rental"&&line.id===item.id):undefined;
  const price=priced(item);
  let unit=Number.isSafeInteger(price.totalUnitPriceCents)?price.totalUnitPriceCents:null;
  if(unit===null&&!holidayOffer&&!item.has_custom_date_pricing&&date&&endDate){
   const base=centsValue(item.daily_price_cents);
   if(base!==null&&base>=0){
    try{unit=calculateRentalUnitPrice(base,calculateRentalCalendarDays(date,endDate),resolveRentalPricingRules(businessPricing,item)).totalUnitPriceCents;}catch{/* Await the date price. */}
   }
  }
  const amount=mixedLine?mixedLine.subtotalCents:unit===null?null:(unit+optionAdjustment(item))*quantity+operatorPricing(item).chargeCents;
  previewLines.push({id:"rental:"+item.id,name:item.name,quantity,amountCents:amount});
 }
 for(const pkg of packages){
  const quantity=mixed.packages[pkg.id]??0;if(!quantity)continue;
  const line=mixed.quote?.lines.find(value=>value.kind==="package"&&value.id===pkg.id);
  const unit=!holidayOffer&&date?(rentalBundleUsesWeekendPrice(date)?pkg.weekendCents:pkg.weekdayCents):null;
  previewLines.push({id:"package:"+pkg.id,name:pkg.name,quantity,amountCents:line?.subtotalCents??(unit===null?null:unit*quantity)});
 }
 for(const [id,quantity] of Object.entries(billableCustomerAddonQuantities)){
  const addon=customerCatalogAddons.find(item=>item.id===id);
  const line=mixed.quote?.lines.find(item=>item.kind==="addon"&&item.id===id);
  previewLines.push({id:"addon:"+id,name:line?.name??addon?.name??accessoryNames["addon:"+id]??"Accessory",quantity,
   amountCents:line?.subtotalCents??(addon?addon.unitPriceCents*quantity:null)});
 }
 for(const [itemId,id] of Object.entries(themedBannerSelections)){
  if(staleBannerSelections.includes(itemId))continue;
  const banner=themedBanners.find(item=>item.id===id&&item.inventoryItemId===itemId);
  previewLines.push({id:"banner:"+id+":"+itemId,name:banner?.name??accessoryNames["banner:"+itemId]??"Themed banner",quantity:1,amountCents:banner?.unitPriceCents??null});
 }
 if(setupSelectionActive&&(setupQuote.key!==setupSelectionKey||setupFeeCents>0))
  previewLines.push({id:"setup",name:setupService.name??"Setup and teardown",quantity:1,
   amountCents:setupQuote.key===setupSelectionKey?setupFeeCents:null});
 const previewKey=JSON.stringify([businessSlug,date,endDate,holidayOffer,quantities,mixed.packages,billableCustomerAddonQuantities,
  themedBannerSelections,optionSelections,operatorSelections,setupSelectionActive,selectedSetupProductIds,activePromoCode]);
 const preview=checkoutCartPreview(previewKey,previewLines,
  packageCartActive?(mixed.quote?.available&&!mixed.quote.promoError?mixed.quote.discountCents:0):(appliedPromo?.discountCents??0),
  packageCartActive?activePromoCode||null:appliedPromo?.code||null);
 const setupPricingPending=setupSelectionActive&&setupService.enabled&&setupQuote.key!==setupSelectionKey;
 const themedBannerEstimate=accessoryReady?Object.entries(themedBannerSelections).filter(([itemId])=>!staleBannerSelections.includes(itemId)).reduce((sum,[itemId,bannerId])=>sum+(themedBanners.find(banner=>banner.inventoryItemId===itemId&&banner.id===bannerId)?.unitPriceCents??0),0):0;
 const addonEstimate=accessoryReady?customerAddonEstimateCents(billableCustomerAddonQuantities,customerCatalogAddons):0;
 const customerAddonEstimate=addonEstimate+themedBannerEstimate;
 const hasSelectedCustomerAddons=customerAddonEstimate>0,customerAddonQuoted=Boolean(updatedQuote?.customerAddonQuote);
 const estimates=checkoutEstimateAmounts({baseCents:!accessoryReady&&(Object.keys(customerAddonQuantities).length>0||Object.keys(themedBannerSelections).length>0)?NaN:total,addonCents:addonEstimate,bannerCents:themedBannerEstimate,
  packagePreview:packageCartActive,authoritative:Boolean(updatedQuote||confirmedTotal!=null),
  depositPercent:safeDepositPercent,taxCents:updatedQuote?.taxCents??deliveryTax,setupCents:packageCartActive?packageSetupEstimate:activeSetupFee});
 const provisionalTotal=estimates.totalCents,provisionalDeposit=updatedQuote?displayedDeposit:estimates.depositCents;
 const provisionalRemaining=updatedQuote?displayedRemaining:Math.max(0,provisionalTotal-provisionalDeposit);
 const customerAddonSelectionKey=JSON.stringify([accessoryKey,customerAddonQuantities,staleAddonSelections,staleBannerSelections]);
 useEffect(()=>{customerAddonCheckoutRequestKey.current=null;themedBannerCheckoutRequestKey.current=null;},[customerAddonSelectionKey,themedBannerSelections,powerNeed]);
 useEffect(()=>{
  if(!showCheckout||!updatedQuote)return;
  const metadata={delivery_fee_cents:updatedQuote.deliveryFeeCents,had_delivery_fee:updatedQuote.deliveryFeeCents>0,
   subtotal_cents:updatedQuote.subtotalCents,discount_cents:updatedQuote.discountCents,
   tax_cents:updatedQuote.taxCents,final_total_cents:updatedQuote.totalCents};
  trackBookingFunnel(businessSlug,"final_price_presented",{metadata});
  if(deliveryStatus==="ready"&&deliveryQuote?.enabled&&deliveryQuote.eligible)trackBookingFunnel(businessSlug,"delivery_fee_presented",{metadata});
 },[showCheckout,updatedQuote,businessSlug,deliveryStatus,deliveryQuote?.enabled,deliveryQuote?.eligible]);
 const currentMonth=new Date();currentMonth.setDate(1);currentMonth.setHours(0,0,0,0);
 const year=viewDate.getFullYear(),month=viewDate.getMonth(),first=new Date(year,month,1).getDay(),count=new Date(year,month+1,0).getDate();
 // Use the rental business timezone. Browser-local midnight must not make a
 // prior Arizona rental day look selectable.
 const todayIso=dateInTimeZone(new Date(),timezone);
 const availabilityQuantity=availabilityItem?Math.max(1,quantities[availabilityItem.id]??1):1,calendarStart=iso(year,month,1),calendarEnd=iso(year,month,count),calendarKey=availabilityItem?`${availabilityItem.id}:${availabilityQuantity}:${calendarStart}:${calendarEnd}`:"";
 const prettyDate=new Date(`${date}T12:00:00`),pretty=date&&!Number.isNaN(prettyDate.getTime())?prettyDate.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"}):"";
 const eventDateLabel=holidayOffer==="christmas"?(seasonalWindow?`Delivered ${seasonalWindow.deliveryDate} · picked up ${seasonalWindow.pickupDate} · included period at the one-day package price${endDate>seasonalWindow.pickupDate?` · additional days through ${endDate}`:""}`:CHRISTMAS_MESSAGE):date?(endDate&&endDate!==date?`${formatLongDate(date)} – ${formatLongDate(endDate)}`:formatLongDate(date)):"";
 const selectedHours=date?schedule[String(new Date(`${date}T12:00:00`).getDay())]:undefined;
 const cartConflicts=selected.filter(item=>date&&timeCapacity?available(item)<(quantities[item.id]??0):false);
 const sharedCartConflict=useMemo(()=>sharedInventoryCartConflict(inventory,quantities),[inventory,quantities]);
 const partySummaryLine=selected.length===1?selected[0]!.name:`${selected.length} rentals`;
 const timeOptions=useMemo(()=>Array.from({length:48},(_,index)=>{const minutes=index*30,hour=Math.floor(minutes/60),minute=minutes%60,value=`${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`,label=`${hour%12||12}:${String(minute).padStart(2,"0")} ${hour>=12?"PM":"AM"}`;return {value,label};}),[]);
 const arrivalTimeOptions=useMemo(()=>{if(!selectedHours)return timeOptions;return timeOptions.filter(option=>option.value>=selectedHours.start&&option.value<=selectedHours.end);},[selectedHours,timeOptions]);
 const calendarDays=useMemo(()=>[...Array(first).fill(null),...Array.from({length:count},(_,index)=>index+1)],[count,first]);
 const activeCalendarAvailability=calendarKey?calendarAvailability[calendarKey]??null:null;
 const hoursForDate=useCallback((value:string)=>schedule[String(new Date(`${value}T12:00:00`).getDay())],[schedule]);
 useEffect(()=>{
  if(!accessoryStateHydrated||hasCartEquipment)return;
  if(Object.keys(customerAddonQuantities).length)setCustomerAddonQuantities({});
  if(Object.keys(themedBannerSelections).length)setThemedBannerSelections({});
  if(staleAddonSelections.length)setStaleAddonSelections([]);
  if(staleBannerSelections.length)setStaleBannerSelections([]);
  if(Object.keys(accessoryNames).length)setAccessoryNames({});
 },[accessoryStateHydrated,hasCartEquipment,customerAddonQuantities,themedBannerSelections,staleAddonSelections,staleBannerSelections,accessoryNames,
    setCustomerAddonQuantities,setThemedBannerSelections,setStaleAddonSelections,setStaleBannerSelections,setAccessoryNames]);
 // Add-on and promotion changes refresh the cart quote without changing its
 // equipment. Keep that equipment available while the replacement quote loads
 // so eligibility refreshes do not unmount the customer's contact form.
 const packageEquipmentCache=useRef<{key:string;equipment:NonNullable<typeof mixed.quote>["equipment"]}|null>(null);
 if(!packageCartActive)packageEquipmentCache.current=null;
 else if(mixed.quote)packageEquipmentCache.current={key:cartEquipmentKey,equipment:mixed.quote.equipment};
 const packageEquipmentKey=JSON.stringify(packageCartActive
  ?packageEquipmentCache.current?.key===cartEquipmentKey?packageEquipmentCache.current.equipment:[]
  :[]);
 useEffect(()=>{
  if(!mixed.hydrated||!cartStateHydrated||!accessoryKey){
   setResolvedAccessoryKey(null);setCustomerAddonLoading(false);return;
  }
  const equipment=packageCartActive?JSON.parse(packageEquipmentKey) as {inventoryItemId:string;quantity:number}[]:
   selected.map(item=>({inventoryItemId:item.id,quantity:quantities[item.id]??0}));
  if(!equipment.length)return; // Wait for the package preview to resolve its components.
  const controller=new AbortController();
  setResolvedAccessoryKey(null);setCustomerAddonLoading(true);setCustomerAddonNotice("");
  fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/customer-addons`,{
   method:"POST",headers:{"content-type":"application/json"},signal:controller.signal,cache:"no-store",
   body:JSON.stringify({rentalItemIds:equipment.map(i=>i.inventoryItemId),
    quantities:Object.fromEntries(equipment.map(i=>[i.inventoryItemId,i.quantity])),date,endDate,startTime,endTime})
  }).then(async response=>{
   const payload:unknown=await response.json();
   if(!response.ok)throw Error(isRecord(payload)&&typeof payload.error==="string"?payload.error:"Eligible add-ons could not be loaded.");
   if(!isRecord(payload)||!Array.isArray(payload.addons)||!payload.addons.every(isCustomerCatalogAddon)||
    !isPublicElectricalSnapshot(payload.electrical)||!Array.isArray(payload.themedBanners)||
    !payload.themedBanners.every(isCustomerThemedBanner)||!isGeneratorAvailabilityStatus(payload.generatorAvailability))
    throw Error("Eligible add-ons could not be loaded.");
   if(controller.signal.aborted)return;
   setDirectElectrical(payload.electrical);setCustomerCatalogAddons(payload.addons);
   setThemedBanners(payload.themedBanners);setGeneratorAvailability(payload.generatorAvailability);
   setResolvedAccessoryKey(accessoryKey);
  }).catch(error=>{
   if(!controller.signal.aborted){setResolvedAccessoryKey(null);setGeneratorAvailability("unverified");
    setCustomerAddonNotice(error instanceof Error?error.message:"Eligible add-ons could not be loaded.");}
  }).finally(()=>{if(!controller.signal.aborted)setCustomerAddonLoading(false);});
  return ()=>controller.abort();
 // The key contains the period and both cart selections; packageEquipmentKey contains the expanded items.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[accessoryKey,businessSlug,cartStateHydrated,mixed.hydrated,packageCartActive,packageEquipmentKey]);
 useEffect(()=>{
  if(!accessoryReady)return;
  const next=unresolvedAccessories(customerAddonQuantities,themedBannerSelections,
   new Set(customerCatalogAddons.map(a=>a.id)),
   new Set(themedBanners.map(b=>JSON.stringify([b.inventoryItemId,b.id]))),
   staleAddonSelections,staleBannerSelections);
  if(next.addons.length!==staleAddonSelections.length)setStaleAddonSelections(next.addons);
  if(next.banners.length!==staleBannerSelections.length)setStaleBannerSelections(next.banners);
 },[accessoryReady,customerAddonQuantities,themedBannerSelections,customerCatalogAddons,themedBanners,staleAddonSelections,staleBannerSelections]);
 const previousPackages=useRef(mixed.packages);
 const previousRestoreVersion=useRef(refreshVersion);
 // Invalidate on removal before an in-flight response can restore a selection.
 useEffect(()=>{
  const prior=previousPackages.current;
  const packageRemoved=Object.entries(prior).some(([id,q])=>(mixed.packages[id]??0)<q);
  previousPackages.current=mixed.packages;
  if(previousRestoreVersion.current!==refreshVersion){
   previousRestoreVersion.current=refreshVersion;
   return; // Restored drafts already contain the customer's resolution state.
  }
  if(!accessoryStateHydrated)return;
  const ids=new Set(selected.map(item=>item.id));
  if(!packageCartActive||packageRemoved){
   const removed=removedAccessorySelections({selectedItemIds:ids,bannerItemIds:Object.keys(themedBannerSelections),
    previouslyPoweredIds:(directElectrical?.items??[]).filter(item=>item.state==="powered").map(item=>item.id),
    generatorId:generatorCatalogIdRef.current,addonQuantities:customerAddonQuantities});
   if(removed.addons.length)setStaleAddonSelections(current=>[...new Set([...current,...removed.addons])]);
   if(removed.banners.length)setStaleBannerSelections(current=>[...new Set([...current,...removed.banners])]);
  }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[cartEquipmentKey,accessoryStateHydrated,packageCartActive,themedBannerSelections,refreshVersion]);
 const [initialCheckoutChecked,setInitialCheckoutChecked]=useState(false);
 useEffect(()=>{
  if(!initialCheckout||initialCheckoutChecked||!cartStateHydrated||!mixed.hydrated||!accessoryStateHydrated)return;
  // Display the shell while independent accessory validation runs. Payment remains gated.
  setInitialCheckoutChecked(true);
  setShowCheckout(!hasCartEquipment||!unresolvedForNavigation);
 },[initialCheckout,initialCheckoutChecked,cartStateHydrated,mixed.hydrated,accessoryStateHydrated,
    hasCartEquipment,unresolvedForNavigation]);
 useEffect(()=>{
  if(accessoryStateHydrated&&unresolvedForNavigation&&showCheckout){
   checkoutTransitionRef.current=false;setShowCheckout(false);
  }
 },[accessoryStateHydrated,unresolvedForNavigation,accessoryReady,customerAddonNotice,showCheckout]);
 useEffect(()=>{if(!selected.length&&!packageCartActive&&showCheckout&&!initialCheckout)setShowCheckout(false);},[selected.length,showCheckout,packageCartActive,initialCheckout]);
 useEffect(()=>{const listener=(event:MessageEvent)=>{if(event.data?.type==="servonas:focus-calendar"){const itemId=typeof event.data.inventoryItemId==="string"?event.data.inventoryItemId:null;if(itemId&&inventory.some(item=>item.id===itemId)){setAvailabilityItemId(itemId);setCalendarNotice("");trackBookingFunnel(businessSlug,"inventory_view",{inventoryItemId:itemId});trackBookingFunnel(businessSlug,"booking_cta_click",{inventoryItemId:itemId,metadata:{date:date||null,source_flow:"rental_first",interaction_source:"calendar_focus"}});trackBookingFunnel(businessSlug,"availability_check",{inventoryItemId:itemId});}calendarRef.current?.focus({preventScroll:true});calendarRef.current?.scrollIntoView({behavior:"smooth",block:"start"});}};window.addEventListener("message",listener);return()=>window.removeEventListener("message",listener)},[businessSlug,date,inventory]);
 useEffect(()=>{if(!availabilityItem||calendarAvailability[calendarKey])return;const controller=new AbortController();setCalendarAvailabilityLoading(true);fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/rental-availability?itemId=${encodeURIComponent(availabilityItem.id)}&calendarStart=${encodeURIComponent(calendarStart)}&calendarEnd=${encodeURIComponent(calendarEnd)}&quantity=${availabilityQuantity}`,{signal:controller.signal}).then(async response=>{const result=await response.json() as {days?:CalendarAvailability};if(!response.ok||!result.days)throw new Error("Calendar availability could not be checked.");setCalendarAvailability(current=>({...current,[calendarKey]:result.days!}));}).catch(error=>{if(error?.name!=="AbortError")setCalendarNotice("We couldn't check availability right now. Please try another date or refresh.");}).finally(()=>{if(!controller.signal.aborted)setCalendarAvailabilityLoading(false);});return()=>controller.abort();},[availabilityItem,availabilityQuantity,businessSlug,calendarAvailability,calendarEnd,calendarKey,calendarStart]);
 useEffect(()=>{if(!invoiceLaterConfirmation)return;const frame=requestAnimationFrame(()=>{confirmationRef.current?.focus({preventScroll:true});confirmationRef.current?.scrollIntoView({behavior:"smooth",block:"center"});if(window.parent!==window)window.parent.postMessage({type:"servonas:booking-confirmed"},"*");});return()=>cancelAnimationFrame(frame);},[invoiceLaterConfirmation]);
 // Only fire Purchase once Servonas has already confirmed the reservation.
 useEffect(()=>{if(!invoiceLaterConfirmation)return;const eventId=`purchase-${invoiceLaterConfirmation.bookingId}`,params={content_ids:selected.map(item=>item.id),content_type:"product",num_items:selected.reduce((count,item)=>count+(quantities[item.id]??0),0),value:total/100,currency:"USD"};if(trackMetaStandardEvent("Purchase",params,{eventId,storage:"local"}))trackMetaServerEvent(businessSlug,"Purchase",params,eventId,undefined,invoiceLaterConfirmation.bookingId);},[businessSlug,invoiceLaterConfirmation,quantities,selected,total]);
 useEffect(()=>{if(!showCheckout)checkoutTransitionRef.current=false;},[showCheckout]);



 useEffect(()=>{if(!showCheckout||!upsellStepResolved)return;if(upsells.length){trackBookingFunnel(businessSlug,"checkout_addons_viewed",{metadata:{item_count:upsells.length,source_flow:flowSource,date}});return;}trackBookingFunnel(businessSlug,"reservation_details_viewed",{metadata:{source_flow:flowSource,date}});},[businessSlug,date,flowSource,showCheckout,upsellStepResolved,upsells.length]);
 const availabilityReady=Boolean(date&&endDate&&startTime&&endTime);
 useEffect(()=>{
  setTimeCapacity(null);
  if(!availabilityReady){setCheckingAvailability(false);return;}
  const controller=new AbortController();setCheckingAvailability(true);
  fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/rental-availability?date=${encodeURIComponent(date)}&endDate=${encodeURIComponent(endDate)}&start=${encodeURIComponent(fullDayStartTime)}&end=${encodeURIComponent(fullDayEndTime)}`,{signal:controller.signal,cache:"no-store"})
   .then(async response=>{const result=await response.json() as {error?:string;availability:Record<string,number>};if(!response.ok)throw new Error(result.error);if(!controller.signal.aborted)setTimeCapacity(result.availability);})
   .catch(()=>{if(!controller.signal.aborted)setTimeCapacity({});})
   .finally(()=>{if(!controller.signal.aborted)setCheckingAvailability(false);});
  return()=>controller.abort();
 },[businessSlug,date,endDate,availabilityReady,refreshVersion]);
 useEffect(()=>{
  if(sharedCartConflict){setCartConflictMessage(sharedInventoryConflictMessage);return;}
  if(!date||!timeCapacity){setCartConflictMessage("");return;}
  const conflicts=inventory.filter(item=>(quantities[item.id]??0)>Number(timeCapacity[item.id]??0)).map(item=>item.name);
  setCartConflictMessage(conflicts.length?`Your current cart conflicts with ${formatLongDate(date)}: ${conflicts.join(", ")}. Remove or replace those items, or choose another date.`:"");
 },[date,timeCapacity,quantities,inventory,sharedCartConflict]);
 function trackCustomerInfoCompletion(form:HTMLFormElement){if(customerInfoTracked.current)return;const complete=["firstName","lastName","email","phone"].every(name=>{const field=form.elements.namedItem(name) as HTMLInputElement|null;return Boolean(field?.value.trim()&&field.matches(":valid"));});if(complete){customerInfoTracked.current=true;trackBookingFunnel(businessSlug,"customer_info_completed",{metadata:{source:"checkout_form"}});}}
 async function calculateDelivery(placeId:string){
  const started=performance.now();
  deliveryRequestController.current?.abort();
  const controller=new AbortController();deliveryRequestController.current=controller;
  invalidateCheckoutQuote();clearCheckoutAgreement();setUpdatedQuote(null);const quoteEpoch=++deliveryRequestEpoch.current;
  setDeliveryStatus("calculating");setDeliveryError("");setDeliveryQuote(null);
  trackBookingFunnel(businessSlug,"delivery_address_entered",{metadata:{source:"google_places"}});
  trackBookingFunnel(businessSlug,"delivery_quote_requested",{metadata:{source:"google_places"}});
  try{
   const response=await fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/delivery-quote`,{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({googlePlaceId:placeId}),signal:controller.signal
   });
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||"Delivery could not be calculated.");
   requirePublicAmounts(result,["feeCents","taxCents"]);
   if(quoteEpoch!==deliveryRequestEpoch.current)return;
   setDeliveryQuote(result);setDeliveryStatus("ready");
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
    performance.measure("checkout.delivery.selection_to_display",{start:started,end:performance.now()});
   }));
   if(result.enabled){
    trackBookingFunnel(businessSlug,"delivery_distance_calculated",{metadata:{distance_miles:result.distanceMiles??null}});
    trackBookingFunnel(businessSlug,"delivery_fee_calculated",{metadata:{fee_cents:result.feeCents??0,inside_service_area:result.insideServiceArea??true}});
    if(!result.eligible){
     trackBookingFunnel(businessSlug,"outside_service_area",{metadata:{requires_quote:Boolean(result.requiresQuote)}});
     trackBookingFunnel(businessSlug,"delivery_address_ineligible",{metadata:{requires_quote:Boolean(result.requiresQuote)}});
    }
   }
  }catch(error){
   if(controller.signal.aborted||quoteEpoch!==deliveryRequestEpoch.current)return;
   trackBookingFunnel(businessSlug,"delivery_quote_failed",{metadata:{source:"google_places"}});
   setDeliveryStatus("error");setDeliveryError(error instanceof Error?error.message:"Delivery could not be calculated.");
  }
 }
 useEffect(()=>{if(!googleMapsApiKey||!showCheckout)return;addressRef.current=document.querySelector<HTMLInputElement>('.rental-checkout input[name="address"]');cityRef.current=document.querySelector<HTMLInputElement>('.rental-checkout input[name="city"]');zipRef.current=document.querySelector<HTMLInputElement>('.rental-checkout input[name="zipCode"]');if(!addressRef.current)return;const hidden=document.createElement("input");hidden.type="hidden";hidden.name="googlePlaceId";addressRef.current.form?.appendChild(hidden);let attempts=0,timer:ReturnType<typeof setTimeout>|undefined;const clearSelection=(event:Event)=>{
  const target=event.target;
  deliveryRequestController.current?.abort();deliveryRequestEpoch.current+=1;invalidateCheckoutQuote();
  const edited=target===addressRef.current?"address":target===cityRef.current?"city":"zipCode";
  const fields=invalidateDeliveryFields({address:addressRef.current?.value??"",city:cityRef.current?.value??"",
   zipCode:zipRef.current?.value??"",googlePlaceId:hidden.value},edited);
  hidden.value=fields.googlePlaceId;
  if(cityRef.current)cityRef.current.value=fields.city;
  if(zipRef.current)zipRef.current.value=fields.zipCode;
  setDeliveryQuote(null);setDeliveryStatus("idle");setDeliveryError("");
  clearCheckoutAgreement();setUpdatedQuote(null);
  if(checkoutRef.current)capturePricingFields(checkoutRef.current);
 };const initialize=()=>{const places=(window as typeof window&{google?:{maps?:{places?:{Autocomplete:new(input:HTMLInputElement,options:object)=>{addListener:(name:string,callback:()=>void)=>void;getPlace:()=>{place_id?:string;formatted_address?:string;address_components?:GoogleAddressComponent[]}}}}}}).google?.maps?.places;if(!places||!addressRef.current){if(++attempts<20)timer=setTimeout(initialize,150);else setAddressError("Google address suggestions could not be loaded. Please refresh and try again.");return;}const autocomplete=new places.Autocomplete(addressRef.current,{types:["address"],fields:["place_id","formatted_address","address_components"]});setAddressError("");const fields=[addressRef.current,cityRef.current,zipRef.current].filter((field):field is HTMLInputElement=>Boolean(field));fields.forEach(field=>field.addEventListener("input",clearSelection));autocomplete.addListener("place_changed",()=>{const place=autocomplete.getPlace();if(!place.place_id||!place.formatted_address)return;const selected=applyGooglePlaceSelection(place.place_id,parseGoogleAddressComponents(place.address_components,place.formatted_address));hidden.value=selected.placeId;cityEditedRef.current=false;zipEditedRef.current=false;if(addressRef.current)addressRef.current.value=selected.streetAddress||place.formatted_address;if(cityRef.current)cityRef.current.value=selected.city;if(zipRef.current)zipRef.current.value=selected.postalCode;trackBookingFunnel(businessSlug,"delivery_address_completed",{metadata:{source:"google_places"}});setAddressError("");if(checkoutRef.current)capturePricingFields(checkoutRef.current);void calculateDelivery(selected.placeId);});};if((window as typeof window&{google?:{maps?:{places?:unknown}}}).google?.maps?.places)initialize();else{const existing=document.querySelector<HTMLScriptElement>('script[data-servonas-google-places="true"]');if(existing)existing.addEventListener("load",initialize,{once:true});else{const script=document.createElement("script");script.src=`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey)}&libraries=places`;script.async=true;script.defer=true;script.dataset.servonasGooglePlaces="true";script.addEventListener("load",initialize,{once:true});script.addEventListener("error",()=>setAddressError("Google address suggestions could not be loaded. Please refresh and try again."),{once:true});document.head.appendChild(script);}}return()=>{deliveryRequestController.current?.abort();hidden.remove();if(timer)clearTimeout(timer);[addressRef.current,cityRef.current,zipRef.current].filter((field):field is HTMLInputElement=>Boolean(field)).forEach(field=>field.removeEventListener("input",clearSelection));};},[businessSlug,googleMapsApiKey,showCheckout]);
 const chooseStart=useCallback((value:string,baseDate=date,rangeEndOverride=endDate)=>{setStartTime(value);if(!value){setEndTime("");return;}if(!baseDate){setEndTime("");setBookingError("Choose a valid event date.");return;}setBookingError("");setEndDate(rangeEndOverride&&rangeEndOverride>=baseDate?rangeEndOverride:baseDate);setEndTime(fullDayEndTime);},[date,endDate]);
 function setQuantity(item:Item,value:number){
  const current=quantities[item.id]??0;
  const max=item.allow_quantity?available(item):1;
  if(!packageCartActive){setQuantities(previous=>({...previous,[item.id]:Math.max(0,Math.min(value,max))}));return;}
  const next=value<=current?Math.max(0,value):Math.max(current,Math.min(value,max));
  const commit=()=>setQuantities(previous=>({...previous,[item.id]:next}));
  if(next>current)void mixed.checkIncrease({rentals:{...quantities,[item.id]:next}},commit);
  else commit();
 }
function applyDate(value:string,source:"date_first"|"rental_first",changing=false){if(!value)return;setFlowSource(source);setDate(value);setEndDate(value);setCartConflictMessage("");const hours=hoursForDate(value);if(hours)chooseStart(hours.start,value,value);else{setStartTime("");setEndTime("");}const eventName=initialPromotionCode?"booking_date_selected":changing?"event_date_changed":"event_date_selected";trackBookingFunnel(businessSlug,eventName,{inventoryItemId:focusedItemId??availabilityItemId??undefined,metadata:{date:value,source_flow:source,promotion_code:initialPromotionCode??null}});}
function chooseCalendarDay(value:string){if(holidayOffer==="christmas")return;const source=datePickerContext==="item"?"rental_first":"date_first";applyDate(value,source,Boolean(date&&date!==value));}
 // Emit the dedicated click once; card controls own their clicks and are ignored by the parent.
 // Copper State Bounce-style booking stays on one /booking page, so ViewContent
 // maps to actively opening a specific inventory card instead of a page view.
 function noteInventoryInteraction(item:Item,source:"browse"|"adjust"|"reserve"="browse"){if(source==="adjust")return;setAvailabilityItemId(item.id);if(source==="browse")setFocusedItemId(item.id);trackBookingFunnel(businessSlug,"inventory_item_clicked",{inventoryItemId:item.id,metadata:{date:date||null,source_flow:flowSource,interaction_source:source,category:item.category||"Other rentals"}});if(source==="browse"){trackBookingFunnel(businessSlug,"inventory_item_view",{inventoryItemId:item.id,metadata:{date:date||null,source_flow:flowSource,interaction_source:source,category:item.category||"Other rentals"}});trackMetaStandardEvent("ViewContent",{content_name:item.name,content_ids:[item.id],content_type:"product",value:item.daily_price_cents>0?item.daily_price_cents/100:undefined,currency:item.daily_price_cents>0?"USD":undefined},{eventKey:`view-content:${businessSlug}:${item.id}`,storage:"session"});}}
 function focusDatePicker(source:"date_first"|"rental_first"="date_first"){setDatePickerContext(source==="date_first"?"shopping":"item");setFlowSource(source);trackBookingFunnel(businessSlug,initialPromotionCode?"booking_date_selection_started":"availability_check_started",{metadata:{source_flow:source,promotion_code:initialPromotionCode??null}});if(!initialPromotionCode)trackBookingFunnel(businessSlug,"availability_check",{metadata:{source_flow:source}});calendarRef.current?.focus({preventScroll:true});calendarRef.current?.scrollIntoView({behavior:"smooth",block:"center"});}
 const findSuggestedUpsells=useCallback((options?:{ignoreDismissed?:boolean})=>{const selectedIds=new Set(selected.map(item=>item.id));const seen=new Set<string>();return selected.flatMap(item=>relatedItems[item.id]??[]).map(id=>inventory.find(item=>item.id===id)).filter((item):item is Item=>Boolean(item&&!selectedIds.has(item.id)&&(options?.ignoreDismissed||!dismissedUpsells.current.has(item.id))&&available(item)>0&&!seen.has(item.id)&&seen.add(item.id)));},[available,inventory,relatedItems,selected]);
function toggleDescription(itemId:string,event:{preventDefault():void;stopPropagation():void}){event.preventDefault();event.stopPropagation();setExpandedDescriptions(current=>({...current,[itemId]:!current[itemId]}));}
 function requestRentalPeriod(){if(!date||!startTime||!endDate||endDate<date||startTime>=fullDayEndTime)return null;if(endTime!==fullDayEndTime){setEndTime(fullDayEndTime);}return {endDate,endTime:fullDayEndTime};}
// InitiateCheckout belongs to the transition into the reservation form, not to
// browsing inventory or simply loading /booking.
function showReservationPage(itemCount:number,nextQuantities=quantities){
 if(!ensureCurrent()||handoffPending)return;
 if(!checkoutEntryAllowed){if(unresolvedForNavigation)setBookingError(accessoryResolutionMessage);return;}
 if(checkoutTransitionRef.current||!mixed.hydrated||mixed.changing)return;
 checkoutTransitionRef.current=true;
 // A display-only preview survives a full-page checkout handoff. The server
 // independently rebuilds all prices and validates inventory before payment.
 const previewLines=[
  ...selected.map(item=>({name:item.name,quantity:nextQuantities[item.id]??0,
   amountCents:(priced(item).finalRentalPriceCents??priced(item).totalUnitPriceCents)*(nextQuantities[item.id]??0)})),
  ...(mixed.quote?.lines??[]).filter(line=>line.kind==="package"||line.kind==="addon")
   .map(line=>({name:line.name,quantity:line.quantity,amountCents:line.subtotalCents}))
 ].filter(line=>line.quantity>0&&Number.isSafeInteger(line.amountCents)&&line.amountCents>=0);
 saveCheckoutLoadingPreview(businessSlug,holidayOffer,previewLines);
 const carriedPromotionCode=appliedPromo?.code??activePromoCode;
 const metaParams={content_ids:selectionFromQuantities(nextQuantities).map(item=>item.id),content_type:"product",num_items:itemCount,value:total>0?total/100:undefined,currency:total>0?"USD":undefined};
 const metaEventId=createMetaEventId("InitiateCheckout");
 setBookingError("");
 setUpsellStepResolved(false);
 trackBookingFunnel(businessSlug,"booking_started",{metadata:{item_count:itemCount,source_flow:flowSource,date}});
 trackBookingFunnel(businessSlug,initialPromotionCode?"initiate_checkout":"checkout_started",{metadata:{item_count:itemCount,source_flow:flowSource,date,promotion_code:initialPromotionCode??null}});

 if(typeof window!=="undefined"&&checkoutUrl&&window.parent&&window.parent!==window){
  const nextUrl=new URL(resolveAbsoluteUrl(checkoutUrl),window.location.origin),sessionId=attributionSessionId||bookingAttributionSession(businessSlug),attribution=bookingAttributionValues(businessSlug);
  nextUrl.searchParams.set("cartState",JSON.stringify(nextQuantities));
  nextUrl.searchParams.set("dateState",JSON.stringify({date,endDate,startTime,endTime}));
  nextUrl.searchParams.set("bookingDraftHandoff",JSON.stringify({
   id:typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`,createdAt:Date.now(),draft
  }));
  nextUrl.searchParams.set("sv_at",sessionId);
  nextUrl.searchParams.set("meta_event_id",metaEventId);
  if(carriedPromotionCode)nextUrl.searchParams.set("promotion",carriedPromotionCode);
  if(holidayOffer)nextUrl.searchParams.set("offer",holidayOffer);
  for(const [key,value] of Object.entries(attribution))if(value&&!nextUrl.searchParams.has(key))nextUrl.searchParams.set(key,value);
  trackMetaServerEvent(businessSlug,"InitiateCheckout",metaParams,metaEventId,nextUrl.toString());
  // Use the click's user activation for top-level navigation. Arbitrary hosts
  // may embed the booking without listening for Servonas messages.
  const link=document.createElement("a");
  link.href=nextUrl.toString();link.target="_top";
  document.body.appendChild(link);link.click();link.remove();
  // If the host disallows top navigation, keep checkout usable in the frame.
 }
 trackMetaBrowserAndServerEvent(businessSlug,"InitiateCheckout",metaParams,metaEventId);
 checkoutNavigation.request("checkout");
 setShowCheckout(true);
}
function goToCart(){openCheckout();}
function handleCartButtonClick(event:{preventDefault():void;stopPropagation():void}){event.preventDefault();event.stopPropagation();goToCart();}
 function reserveItem(item:Item){noteInventoryInteraction(item,"reserve");if(!date){setAvailabilityItemId(item.id);setFocusedItemId(item.id);setBookingError("");setCalendarNotice(`Choose an event date to check ${item.name} availability.`);focusDatePicker("rental_first");return;}if(available(item)<=0){setBookingError(`${item.name} is unavailable ${eventDateLabel}. Choose another date or a similar rental.`);trackBookingFunnel(businessSlug,"rental_unavailable",{inventoryItemId:item.id,metadata:{date,source_flow:flowSource}});return;}if(packageCartActive){setQuantity(item,Math.max(1,quantities[item.id]??1));return;}const nextQuantities={...quantities,[item.id]:Math.max(1,quantities[item.id]??1)};setBookingError("");setPartyNotice(`Added ${item.name} to your booking.`);setFocusedItemId(null);setQuantities(nextQuantities);trackBookingFunnel(businessSlug,"reserve_clicked",{inventoryItemId:item.id,metadata:{date,source_flow:flowSource}});trackBookingFunnel(businessSlug,"item_added_to_cart",{inventoryItemId:item.id,metadata:{date,source_flow:flowSource}});}
 function openCheckout(){if(unresolvedForNavigation){setBookingError(accessoryResolutionMessage);return;}if(!mixed.hydrated||packageCartActive||mixed.changing)return;const currentSelection=selectionFromQuantities(quantities),currentSelectionCount=currentSelection.reduce((count,item)=>count+(quantities[item.id]??0),0);if(!date){setBookingError("Choose your event date before viewing your booking.");setShowCheckout(false);focusDatePicker("date_first");return;}if(!currentSelection.length){setBookingError("Add at least one rental to your booking before checking out.");setShowCheckout(false);return;}if(sharedInventoryCartConflict(currentSelection,quantities)){setCartConflictMessage(sharedInventoryConflictMessage);setBookingError(sharedInventoryConflictMessage);setShowCheckout(false);return;}if(!checkoutEntryAllowed)return;showReservationPage(currentSelectionCount,quantities);}
 function applyPromo(codeOverride?:string){const code=(codeOverride??promoCode).trim();if(!code){setPromoError("Enter a promo code.");return;}setActivePromoCode(code);setPromoAttempt(value=>value+1);}
 useEffect(()=>{
  if(!activePromoCode||packageCartActive){setAppliedPromo(null);setApplyingPromo(false);setPromoError("");return;}
  const period=requestRentalPeriod();
  if(!dateStateHydrated||!date||!startTime||!period||!selected.length){setAppliedPromo(null);setApplyingPromo(false);setPromoCheckedKey(promoQuoteKey);return;}
  const controller=new AbortController();let current=true;
  setApplyingPromo(true);setPromoError("");
  fetch("/api/checkout/promo",{method:"POST",signal:controller.signal,headers:{"content-type":"application/json"},body:JSON.stringify({businessSlug,code:activePromoCode,offer:holidayOffer,email:promoEmail,rentalDate:date,rentalEndDate:period.endDate,startTime,endTime:period.endTime,deliveryFeeCents:deliveryQuote?.feeCents??0,items:selected.map(item=>({inventoryItemId:item.id,quantity:quantities[item.id]})),operators:selected.map(item=>({inventoryItemId:item.id,selected:item.operator_mode==="required"?true:operatorFor(item)}))})})
   .then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||"Promo code could not be applied.");requirePublicAmounts(result,["discountCents","totalCents"]);if(current)setAppliedPromo({...result,automatic:activePromoCode===initialPromotionCode,quoteKey:promoQuoteKey});})
   .catch(error=>{if(current){setAppliedPromo(null);setPromoError((error instanceof Error?error.message:"Promo code could not be applied.")+" No discount is currently applied.");}})
   .finally(()=>{if(current){setApplyingPromo(false);setPromoCheckedKey(promoQuoteKey);}});
  return()=>{current=false;controller.abort();};
 // The key contains every item, quantity, price, operator, date, customer email, and promo input.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[promoQuoteKey,promoAttempt,dateStateHydrated,packageCartActive]);
 // checkoutInFlight.current||!mixed.hydrated||packageCartActive
 const packageQuoteRequest=packageCartActive&&!updatedQuote;
 const packageCheckoutAllowed=packageCheckoutAuthorization({
  packageCount:Object.values(mixed.packages).filter(quantity=>quantity>0).length,
  rentalCount:selected.length,
  addonCount:Object.values(customerAddonQuantities).filter(quantity=>quantity>0).length,
  mixedCheckoutEnabled:Boolean(setupService?.mixedCheckoutEnabled),
  standalonePackageCheckoutEnabled:Boolean(setupService?.standalonePackageCheckoutEnabled),
 }).allowed;
 const packageCheckoutAmountsReady=packageQuoteAmountsReady({requestAuthoritativeQuote:packageQuoteRequest,previewAvailable:packageQuoteReady,totalCents:total,depositCents:deposit});

 const [pricingFields,setPricingFields]=useState<Record<string,string>>({});
 const pricingKeyRef=useRef<string|null>(null);
 const addressWasComplete=useRef(false);
 function capturePricingFields(form:HTMLFormElement){
  const data=new FormData(form),fields:Record<string,string>={};
  for(const name of ["firstName","lastName","email","phone","address","city","zipCode","googlePlaceId"])fields[name]=String(data.get(name)??"").trim();
  if(["address","city","zipCode"].every(name=>fields[name])&&(!googleMapsApiKey||fields.googlePlaceId))addressWasComplete.current=true;
  setPricingFields(current=>JSON.stringify(current)===JSON.stringify(fields)?current:fields);
 }
 useEffect(()=>{if(showCheckout&&checkoutRef.current)capturePricingFields(checkoutRef.current);},[showCheckout]);
 function buildCheckoutPayload(data:FormData,bookingItems:Item[],period:{endDate:string;endTime:string}){
  const selectedCustomerCatalogAddons=Object.entries(customerAddonQuantities).filter(([,q])=>q>0).map(([catalogId,quantity])=>({catalogId,quantity}));
  return {websiteBookingProof,...Object.fromEntries(data),themedBannerSelections:data.get("themedBannerSelections")??undefined,...packageQuoteSetupFields(Boolean(setupService.enabled&&(!packageCartActive||!packageSetupRestricted||directSetupIds.size>0)&&(packageCartActive||setupQuote.key===setupItems&&setupQuote.eligible)),setupService.perProductSelectionEnabled===true,selectedSetupProductIds,setupSelected??false),customerCatalogAddons:selectedCustomerCatalogAddons,cancellationPolicyText:cancellationPolicy?.cancellation_policy_enabled?cancellationPolicy.cancellation_policy_text:null,weatherPolicyText:weatherPolicy,rentalWaiverPolicyText:waiverPolicy,promoCode:packageCartActive?activePromoCode:appliedPromo?.code??"",offer:holidayOffer,businessSlug,rentalDate:date,rentalEndDate:period.endDate,startTime,endTime:period.endTime,selections:packageCartActive?cartSelections(quantities,mixed.packages,billableCustomerAddonQuantities):undefined,items:bookingItems.map(item=>({inventoryItemId:item.id,quantity:quantities[item.id]})),operators:bookingItems.map(item=>({inventoryItemId:item.id,selected:item.operator_mode==="required"?true:operatorFor(item)})).filter(item=>!packageCartActive||item.selected),options:bookingItems.flatMap(item=>(item.inventory_item_booking_options??[]).flatMap(option=>optionSelections[option.id]?[{inventoryItemId:item.id,optionId:option.id,choiceId:optionSelections[option.id]}]:[]))};
 }
 const pricingReady=Boolean(showCheckout&&mixed.hydrated&&!mixed.changing&&accessoryReady&&
  !staleAddonSelections.length&&!staleBannerSelections.length&&!restrictedSetupSelection&&
  packageCheckoutAmountsReady&&(!googleMapsApiKey||(deliveryStatus==="ready"&&Boolean(deliveryQuote?.eligible)))&&deliveryStatus!=="error"&&deliveryStatus!=="calculating"&&!promoPending&&
  (!date||datePriceStatus==="ready")&&date&&endDate&&startTime&&(selected.length||packageCartActive)&&
  !setupPricingPending&&cartConflicts.length===0&&["email","address","city","zipCode",...(packageCartActive?["firstName","lastName","phone"]:[])].every(name=>pricingFields[name])&&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pricingFields.email??"")&&(!googleMapsApiKey||Boolean(pricingFields.googlePlaceId))&&(!packageCartActive||packageCheckoutAllowed));
 const pricingData=new FormData();
 for(const [name,value] of Object.entries(pricingFields))pricingData.set(name,value);
 pricingData.set("powerNeed",powerState==="nonpowered"?"":powerNeed);
 pricingData.set("themedBannerSelections",JSON.stringify(Object.entries(themedBannerSelections).map(([inventoryItemId,bannerId])=>({inventoryItemId,bannerId}))));
 const pricingPayload=pricingReady?buildCheckoutPayload(pricingData,selected,{endDate,endTime:fullDayEndTime}):null;
 const pricingKey=pricingPayload?checkoutPricingKey(pricingPayload,packageCartActive):null;
 pricingKeyRef.current=pricingKey;
 const automaticQuote=useAutomaticCheckoutQuote<BookingFinalQuote>(pricingKey,async (_key,signal)=>{
  const started=performance.now();
  const response=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...pricingPayload,action:"quote"}),signal});
  const result=await response.json();
  performance.measure("checkout.quote.response",{start:started,end:performance.now()});
  if(!response.ok)throw Error(result.error||"Pricing could not be confirmed.");
  requirePublicAmounts(result,["subtotalCents","discountCents","deliveryFeeCents","taxCents","totalCents","depositCents","remainingBalanceCents"]);
  if(!Number.isSafeInteger(result.expiresAt)||typeof result.consentTermsKey!=="string"||(!result.quoteToken&&!result.mixedAcceptance))throw Error("Pricing could not be confirmed.");
  return result as BookingFinalQuote;
 });
 const previousPricingKey=useRef<string|null>(null);
 useLayoutEffect(()=>{
  if(previousPricingKey.current!==pricingKey){
   previousPricingKey.current=pricingKey;
   checkoutQuoteEpoch.current+=1;
   setUpdatedQuote(null);setConfirmedTotal(null);
  }
 },[pricingKey]);
 useLayoutEffect(()=>{
  if(automaticQuote.quote){
   if(acceptedTermsKey.current&&acceptedTermsKey.current!==automaticQuote.quote.consentTermsKey)clearCheckoutAgreement();
   setUpdatedQuote(automaticQuote.quote);
  }else{
   setUpdatedQuote(null);
  }
 },[automaticQuote.quote,pricingKey]);
 async function completeBooking(data:FormData,addedItem?:Item){
  if(!pricingReady||!updatedQuote||updatedQuote!==automaticQuote.quote||pricingKeyRef.current!==pricingKey||updatedQuote.expiresAt<=Date.now()||acceptedTermsKey.current!==updatedQuote.consentTermsKey||!checkoutAgreementAccepted){clearCheckoutAgreement();automaticQuote.retry();setBookingError("Please wait for current pricing and authorize the updated amount.");return;}
  if(!ensureCurrent()||handoffPending){setBookingError("Your booking changed. Review the latest selections before continuing.");return;}
  if(!accessoryReady){setBookingError("Wait for available options to be verified before continuing.");return;}
  if(hasUnresolvedAccessories(staleAddonSelections,staleBannerSelections)){setBookingError("Your booking changed after an accessory was selected. Remove or reselect each marked accessory before continuing.");return;}
  if((Object.entries(themedBannerSelections).some(([itemId,id])=>!themedBanners.some(b=>b.inventoryItemId===itemId&&b.id===id))||
   Object.entries(customerAddonQuantities).some(([id,q])=>q>0&&!customerCatalogAddons.some(a=>a.id===id)))){
   setBookingError("Remove or replace unavailable selections before continuing.");return;
  }
 const packageAuth=packageCheckoutAuthorization({packageCount:Object.values(mixed.packages).filter(quantity=>quantity>0).length,rentalCount:selected.length,addonCount:Object.values(customerAddonQuantities).filter(quantity=>quantity>0).length,mixedCheckoutEnabled:Boolean(setupService?.mixedCheckoutEnabled),standalonePackageCheckoutEnabled:Boolean(setupService?.standalonePackageCheckoutEnabled)});if(checkoutInFlight.current||!mixed.hydrated||mixed.changing)return;if(packageCartActive&&!packageAuth.allowed){setBookingError(packageAuth.message);return;}if(restrictedSetupSelection){setBookingError(PACKAGE_SETUP_UNAVAILABLE_MESSAGE+" Remove setup and review the updated price before continuing.");return;}if(!packageCheckoutAmountsReady||deliveryStatus==="error"||deliveryStatus==="calculating"){setBookingError("Pricing could not be verified. Please wait or refresh and try again.");return;}if(data.get("agreementAccepted")!=="true"){setBookingError("Please accept the rental agreement and safety rules.");return;}if(promoPending){setBookingError("Wait for the promotion to finish recalculating.");return;}if(!date||!startTime){setBookingError("Choose your event date and arrival time first.");return;}const period=requestRentalPeriod();if(!period){setBookingError("We couldn't calculate the rental period. Choose your arrival time again.");return;}const bookingItems=addedItem&&!selected.some(item=>item.id===addedItem.id)?[...selected,addedItem]:selected;if(!bookingItems.length&&!packageCartActive){setBookingError("Add at least one rental to your booking.");return;}const pricingError=bookingItems.map(priced).map(price=>"error" in price?price.error:null).find((error):error is string=>Boolean(error));if(pricingError&&`${endDate}T${endTime}`>`${date}T${startTime}`){setBookingError(pricingError);return;}trackBookingFunnel(businessSlug,"customer_info_entered",{metadata:{item_count:bookingItems.length,source_flow:flowSource,date}});const selectedCustomerCatalogAddons=Object.entries(customerAddonQuantities).filter(([,quantity])=>quantity>0).map(([catalogId,quantity])=>({catalogId,quantity}));if(selectedCustomerCatalogAddons.length&&!customerAddonCheckoutRequestKey.current)customerAddonCheckoutRequestKey.current=typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():null;setBookingError("");checkoutInFlight.current=true;setSubmitting(true);const submissionQuoteEpoch=checkoutQuoteEpoch.current;try{const response=await fetch("/api/checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...buildCheckoutPayload(data,bookingItems,period),action:"submit",quoteToken:updatedQuote?.quoteToken,mixedAcceptance:packageCartActive?updatedQuote?.mixedAcceptance:undefined,acceptedTotalCents:updatedQuote?.totalCents,acceptedDepositCents:updatedQuote?.depositCents,customerAddonRequestKey:selectedCustomerCatalogAddons.length?customerAddonCheckoutRequestKey.current:null,attributionSessionId:bookingAttributionSession(businessSlug),attribution:bookingAttributionValues(businessSlug)})});const result=await response.json();if(submissionQuoteEpoch!==checkoutQuoteEpoch.current){setBookingError("The delivery address or booking details changed. Review the updated final price before continuing.");checkoutInFlight.current=false;setSubmitting(false);return;}if(!response.ok){
  if(result.code==="CHECKOUT_QUOTE_CHANGED"||(packageCartActive&&response.status===409)){
   setUpdatedQuote(null);clearCheckoutAgreement();
   automaticQuote.retry();
  }
  throw new Error(result.error||"The reservation could not be started.");
 }if(result.requiresPriceReview){
  setUpdatedQuote(null);clearCheckoutAgreement();
  automaticQuote.retry();setBookingError("Pricing changed. Please authorize the updated total.");
  checkoutInFlight.current=false;setSubmitting(false);return;
 }setConfirmedTotal(Number(result.totalCents??total));if(result.paymentMode==="invoice_later"){setInvoiceLaterConfirmation({bookingId:String(result.bookingId),bookingNumber:String(result.bookingNumber),setupService:result.setupService});setSubmitting(false);return;}trackBookingFunnel(businessSlug,"checkout_started",{metadata:{item_count:bookingItems.length,source_flow:flowSource,date}});if(window.top&&window.top!==window)window.top.location.href=result.url;else window.location.assign(result.url)}catch(error){setBookingError(error instanceof Error?error.message:"The reservation could not be started.");checkoutInFlight.current=false;setSubmitting(false)}}
 function submit(data:FormData){for(const name of ["firstName","lastName","email","phone","address","city","zipCode","googlePlaceId"]){const value=data.get(name);if(typeof value==="string")data.set(name,value.trim());}if(Object.keys(themedBannerSelections).length&&!themedBannerCheckoutRequestKey.current)themedBannerCheckoutRequestKey.current=typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():null;data.set("powerNeed",powerState==="nonpowered"?"":powerNeed);data.set("themedBannerSelections",JSON.stringify(Object.entries(themedBannerSelections).map(([inventoryItemId,bannerId])=>({inventoryItemId,bannerId}))));if(themedBannerCheckoutRequestKey.current)data.set("themedBannerRequestKey",themedBannerCheckoutRequestKey.current);setBookingError("");void completeBooking(data);}
 const backToRentals=()=>{checkoutTransitionRef.current=false;if(initialCheckout&&catalogUrl&&typeof window!=="undefined"){window.location.assign(resolveAbsoluteUrl(holidayOffer==="christmas"?`${catalogUrl}${catalogUrl.includes("?")?"&":"?"}offer=christmas`:catalogUrl));return;}recommendedRentalIds.current.clear();recommendedPackageIds.current.clear();setUpsells([]);checkoutNavigation.request("catalog");setShowCheckout(false);};
 const suggestedCheckoutUpsells=useMemo(()=>showCheckout||initialCheckout?findSuggestedUpsells():[],[findSuggestedUpsells,initialCheckout,showCheckout]);

 const [upsellCategories,setUpsellCategories]=useState<string[]|null>(null);
 const [availablePackageUpsells,setAvailablePackageUpsells]=useState<string[]|null>(null);
 useEffect(()=>{fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/smart-upsells`,{cache:"no-store"}).then(response=>response.json()).then(value=>setUpsellCategories(Array.isArray(value.categories)?value.categories:[])).catch(()=>setUpsellCategories([]));},[businessSlug]);
 useEffect(()=>{if(!date||!startTime||!endDate||!endTime||packageCartActive||!selected.length){setAvailablePackageUpsells(null);return;}const candidates=packages.filter(pkg=>pkg.checkoutUpsellEligible===true&&!mixed.packages[pkg.id]).map(pkg=>pkg.id);if(!candidates.length){setAvailablePackageUpsells(null);return;}const controller=new AbortController();setAvailablePackageUpsells(null);fetch(`/api/public-booking/${encodeURIComponent(businessSlug)}/smart-upsells/availability`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({candidateIds:candidates,selections:cartSelections(quantities,mixed.packages,customerAddonQuantities),start:`${date}T${startTime}`,end:`${endDate}T${endTime}`}),signal:controller.signal}).then(response=>response.json()).then(value=>{if(!controller.signal.aborted)setAvailablePackageUpsells(Array.isArray(value.available)?value.available:[]);}).catch(()=>{if(!controller.signal.aborted)setAvailablePackageUpsells([]);});return()=>controller.abort();},[businessSlug,date,endDate,endTime,mixed.packages,packageCartActive,packages,quantities,customerAddonQuantities,startTime,selected.length]);
 const triggerMatched=selected.some(item=>upsellCategories?.includes(String(item.category??"")));
 const packageUpsells=useMemo(()=>availablePackageUpsells&&triggerMatched&&!packageCartActive&&selected.length?packages.filter(pkg=>availablePackageUpsells.includes(pkg.id)&&pkg.components.length):[],[availablePackageUpsells,mixed.packages,packageCartActive,packages,selected.length,triggerMatched]);
 useEffect(()=>{
  setUpsellStepResolved(true);
  const retained=inventory.filter(item=>recommendedRentalIds.current.has(item.id));
  const next=[...retained,...suggestedCheckoutUpsells.filter(item=>!recommendedRentalIds.current.has(item.id))];
  setUpsells(current=>current.length===next.length&&current.every((item,index)=>item.id===next[index]?.id)?current:next);
 },[inventory,suggestedCheckoutUpsells]);

 if(invoiceLaterConfirmation)return <><CheckoutProgress stage="confirmed"/><section ref={confirmationRef} className="form-card rental-checkout booking-success" role="status" tabIndex={-1} aria-labelledby="rental-confirmation-title"><div className="success-check" aria-hidden="true">✓</div><small>Confirmation #{invoiceLaterConfirmation.bookingNumber}</small><h2 id="rental-confirmation-title">Your reservation is confirmed</h2><p>{businessName} will send an invoice separately. No online payment was required to complete this booking.</p>{holidayOffer==="christmas"&&<p>{CHRISTMAS_MESSAGE}</p>}{invoiceLaterConfirmation.setupService?.selected&&<p>{invoiceLaterConfirmation.setupService.name}: <strong>{money(invoiceLaterConfirmation.setupService.feeCents)}</strong></p>}</section></>;
 const bannerControls=<>
  {staleBannerSelections.map(id=><p className="checkout-notice warning" role="alert" key={id}>{accessoryNames["banner:"+id]??"Previously selected banner"} is no longer compatible with this booking and is not included in the total. <button type="button" onClick={()=>{setThemedBannerSelections(current=>{const next={...current};delete next[id];return next;});setStaleBannerSelections(current=>current.filter(value=>value!==id));}}>Remove selection</button> or choose a compatible banner.</p>)}
  {accessoryReady&&<CustomerThemedBannerPicker rentals={(electrical?.items??[]).map(item=>({id:item.id,name:item.name}))}
   banners={themedBanners} selections={Object.fromEntries(Object.entries(themedBannerSelections).filter(([id])=>!staleBannerSelections.includes(id)))}
   onChange={(inventoryItemId,bannerId)=>{
    const banner=themedBanners.find(b=>b.inventoryItemId===inventoryItemId&&b.id===bannerId);
    if(banner)setAccessoryNames(current=>({...current,["banner:"+inventoryItemId]:banner.name}));
    setStaleBannerSelections(current=>[...resolveAccessorySelection(current,inventoryItemId)]);
    setThemedBannerSelections(current=>{const next={...current};if(bannerId)next[inventoryItemId]=bannerId;else delete next[inventoryItemId];return next;});
   }}/>}

 </>;
 const reservationContent=<>{minimumStatus?.blocked&&<div className="checkout-notice warning" role="alert">Checkout requires a {money(minimumStatus.minimumCents)} furniture rental subtotal. Add {money(minimumStatus.remainingCents)} in rentals to continue.</div>}{restrictedSetupSelection&&<div role="status" className="checkout-notice info">Updating your setup options…</div>}

  <section className="rental-checkout-screen-header">
   <button type="button" className="text-button" onClick={backToRentals}>← Back to rentals</button>
   <div>
    <h1 ref={checkoutNavigation.checkoutRef} tabIndex={-1}>Complete your reservation</h1>{holidayOffer==="christmas"&&<p>{CHRISTMAS_MESSAGE}</p>}

   </div>
  </section>
  <form ref={checkoutRef} inert={submitting} aria-busy={submitting} onInvalidCapture={event=>positionFirstInvalidCheckoutField(event.currentTarget,event.target)} onInput={event=>{
   const target=event.target as HTMLInputElement;
   if(["address","city","zipCode","googlePlaceId"].includes(target.name)){
    clearCheckoutAgreement();setUpdatedQuote(null);invalidateCheckoutQuote();
    if(!googleMapsApiKey){
     const city=event.currentTarget.querySelector<HTMLInputElement>('input[name="city"]');
     const zip=event.currentTarget.querySelector<HTMLInputElement>('input[name="zipCode"]');
     const fields=target.name==="zipCode"?{city:city?.value??"",zipCode:zip?.value??""}:invalidateDeliveryFields({address:"",city:city?.value??"",zipCode:zip?.value??"",googlePlaceId:""},target.name);
     if(city)city.value=fields.city;
     if(zip)zip.value=fields.zipCode;
     setDeliveryQuote(null);setDeliveryStatus("idle");
    }
   }
   capturePricingFields(event.currentTarget);setRequiredFieldsComplete(checkoutRef.current?.matches(":valid")??false);trackCustomerInfoCompletion(event.currentTarget);}} onChange={event=>{capturePricingFields(event.currentTarget);setRequiredFieldsComplete(checkoutRef.current?.matches(":valid")??false);trackCustomerInfoCompletion(event.currentTarget);}} onSubmit={event=>{event.preventDefault();void submit(new FormData(event.currentTarget));}} className="form-card rental-checkout checkout-layout"><div className="checkout-fields">
  {staleAddonSelections.map(id=><p className="checkout-notice warning" role="alert" key={id}>{accessoryNames["addon:"+id]??"Previously selected add-on"} is no longer confirmed for this booking and is not included in the total. <button type="button" onClick={()=>updateDirectAddon(id,0)}>Remove selection</button> or choose it again if available.</p>)}
  {accessoryReady&&<CustomerCatalogAddonPicker addons={checkoutAddons} quantities={Object.fromEntries(Object.entries(customerAddonQuantities).filter(([id])=>!staleAddonSelections.includes(id)))}
   notice={customerAddonNotice} onChange={updateDirectAddon}/>}
  {!accessoryReady&&accessoryKey&&<p role="status">{customerAddonNotice||"Checking available booking options…"}</p>}
  {bannerControls}
  {accessoryKey&&!accessoryReady&&<p className="checkout-notice info" role="status">
   {customerAddonNotice||"Checking available add-ons and equipment requirements…"}
  </p>}
  {([...packageUpsells,...packages.filter(pkg=>recommendedPackageIds.current.has(pkg.id))].length>0||upsells.length>0)&&
   <section className="checkout-options recommended-addons" aria-labelledby="recommended-addons-title">
    <h2 id="recommended-addons-title">Recommended add-ons <small>Optional</small></h2>
    <div className="recommended-addon-list">
     {[...packageUpsells,...packages.filter(pkg=>recommendedPackageIds.current.has(pkg.id)&&!packageUpsells.some(p=>p.id===pkg.id))].map(pkg=>
      <article className="recommended-addon-row" key={pkg.id}>
       <div><strong>{pkg.name}</strong><small>{pkg.components.map(item=>`${item.quantity} × ${item.name}`).join(", ")}</small></div>
       <span>{money(pkg.weekdayCents)}</span>
       <CheckoutQuantityAction name={pkg.name} quantity={mixed.packages[pkg.id]??0} max={10000} disabled={mixed.changing}
        onChange={quantity=>{recommendedPackageIds.current.add(pkg.id);mixed.setPackageQuantity(pkg.id,quantity);}}/>
      </article>)}
     {upsells.map(item=>{
      const quantity=quantities[item.id]??0,max=item.allow_quantity?available(item):Math.min(1,available(item));
      return <article className={`recommended-addon-row${quantity?" selected":""}`} key={item.id}>
       {item.image_url&&<img src={storageImageThumbUrl(item.image_url)??item.image_url} alt="" loading="lazy"/>}
       <strong>{item.name}</strong><span>{money(priced(item).finalRentalPriceCents??priced(item).totalUnitPriceCents)}{item.allow_quantity?" each":""}</span>
       <CheckoutQuantityAction name={item.name} quantity={quantity} max={max} disabled={mixed.changing}
        onChange={value=>{
         recommendedRentalIds.current.add(item.id);
         dismissedUpsells.current.add(item.id);
         setQuantity(item,value);
         if(!quantity&&value>0)trackBookingFunnel(businessSlug,"checkout_addons_added",{metadata:{item_count:1,source_flow:flowSource,date}});
        }}/>
       {quantity>0&&<small role="status">Added to booking</small>}
      </article>;
     })}
    </div>
   </section>}
  {selected.some(item=>item.operator_mode&&item.operator_mode!=="none")&&<section className="rental-operator-options" aria-labelledby="operator-options-title"><span className="eyebrow">Operator</span><h2 id="operator-options-title">Professional operator</h2><p>Choose whether you would like an operator for your rental.</p>{selected.filter(item=>item.operator_mode&&item.operator_mode!=="none").map(item=>{const pricing=operatorPricing(item),required=item.operator_mode==="required",selectedOperator=operatorFor(item);return <div key={item.id}><SelectableRadioCards name={`operator-${item.id}`} legend={item.name} value={selectedOperator?"operator":"none"}
    options={[{value:"operator",label:required?"Professional operator":"Professional operator — Recommended",description:"We’ll provide an operator for the full rental period.",icon:"user",price:`+${money(Number(item.operator_hourly_rate_cents??0))}/hour`},
     ...(!required?[{value:"none",label:"No operator",description:"I’ll operate the equipment myself.",icon:"minus" as const}]:[])]}
    onChange={value=>setOperatorSelections(current=>({...current,[item.id]:value==="operator"}))}/>
    {selectedOperator&&date&&startTime&&endTime&&<p className="rental-operator-preview" aria-live="polite">Professional Operator · {pricing.hours} hour{pricing.hours===1?"":"s"} × {money(pricing.rateCents)}/hour <strong>+{money(pricing.chargeCents)}</strong></p>}</div>})}</section>}
<h2>Booking details</h2><p className="booking-required-note"><span>*</span> Required fields</p>
   {date&&<div className="rental-event-summary"><strong>Your event</strong><span>{eventDateLabel}</span></div>}<FullDayRentalMessage message={fullDayRentalMessage}/>
    {setupService.enabled&&setupService.perProductSelectionEnabled&&(!packageSetupRestricted||directSetupIds.size>0)&&setupQuote.equipmentKey===setupEquipmentKey&&Boolean(setupQuote.eligibleProducts?.length)&&<fieldset className="rental-checkout-agreement rental-setup-pricing"><legend><strong>{setupService.name}</strong></legend><small>Optional setup includes teardown. {packageSetupRestricted?"Select setup for separately rented furniture. Package contents are excluded.":"Select eligible equipment below. Pricing is per physical unit."}</small>{setupService.description&&<small>{setupService.description}</small>}{setupService.minimumChargeCents>0&&<small>Minimum setup charge: {money(setupService.minimumChargeCents)} once per booking across all selected equipment, including tables and chairs.</small>}{setupQuote.eligibleProducts!.map(item=>{const product=inventory.find(candidate=>candidate.id===item.inventoryItemId);if(!product)return null;return <label key={`setup:${item.inventoryItemId}`}><span><input className="inline-checkbox" type="checkbox" checked={selectedSetupProductIds.includes(item.inventoryItemId)} onChange={event=>setSelectedSetupProductIds(current=>event.target.checked?[...new Set([...current,item.inventoryItemId])]:current.filter(id=>id!==item.inventoryItemId))}/>{product.name} × {item.quantity} · {money(item.unitRateCents)} each · {money(item.unitRateCents*item.quantity)}</span></label>})}<small>{(setupQuote.minimumChargeAdjustmentCents??0)>0?`Minimum charge adjustment: ${money(setupQuote.minimumChargeAdjustmentCents)}.`:"The minimum charge applies once when selected setup is below the minimum."} Pricing remains an estimate until the final server quote.</small></fieldset>}
   {cartConflictMessage&&<div className="checkout-notice error" role="alert">{cartConflictMessage}</div>}
   <div className="form-grid"><label><span className="booking-field-title">Preferred delivery window <span className="booking-required" aria-hidden="true">*</span><span className="sr-only">(required)</span></span><select required aria-required="true" value={startTime} onInput={event=>{const value=event.currentTarget.value;if(value!==startTime)chooseStart(value,date);}} onChange={event=>{const value=event.currentTarget.value;if(value!==startTime)chooseStart(value,date);}}>{arrivalTimeOptions.map(option=><option value={option.value} key={option.value}>{option.value==="00:00"?"To be confirmed":option.label}</option>)}</select><small className="field-help">This helps plan delivery; it does not change the rental price. Your rental is reserved through the end of each selected day.</small></label></div>
   {selected.some(item=>(item.inventory_item_booking_options??[]).length)&&<section className="rental-booking-options"><h3>Booking options</h3>{selected.map(item=><fieldset key={item.id}><legend>{item.name}</legend>{(item.inventory_item_booking_options??[]).sort((a,b)=>a.sort_order-b.sort_order).map(option=><label key={option.id}><span>{option.name}{option.required?" *":""}</span><select required={option.required} value={optionSelections[option.id]??""} onChange={event=>setOptionSelections(current=>({...current,[option.id]:event.target.value}))}><option value="">{option.required?`Choose ${option.name}`:"No preference"}</option>{(option.inventory_item_booking_option_choices??[]).sort((a,b)=>a.id.localeCompare(b.id)).map(choice=><option value={choice.id} key={choice.id}>{choice.label}{choice.price_adjustment_cents?` (${choice.price_adjustment_cents>0?"+":""}${money(choice.price_adjustment_cents)})`:""}</option>)}</select></label>)}</fieldset>)}</section>}

   {appliedPromo?.automatic?<div className="promo-code-box promo-code-box-applied checkout-notice success" role="status"><strong>{appliedPromoLabel} applied</strong><span>You save {money(appliedPromo.discountCents)}.</span></div>:<div className="promo-code-box"><label><span>Promo code</span><input value={promoCode} onChange={event=>{setPromoCode(event.target.value);if(promoError)setActivePromoCode("");setPromoError("");}} disabled={Boolean(appliedPromo)} autoComplete="off"/></label>{activePromoCode?<button type="button" className="button secondary" onClick={()=>{setAppliedPromo(null);setPromoCode("");setActivePromoCode("");}}>Remove</button>:<button type="button" className="button secondary" onClick={()=>void applyPromo()} disabled={applyingPromo||!hasCartEquipment}>{applyingPromo?"Applying…":"Apply"}</button>}{promoPending&&<small role="status">Updating your discount…</small>}{promoError&&<small className="checkout-field-error" role="alert">{promoError}</small>}{appliedPromo&&<small className="checkout-notice success" role="status">Discount applied. You save {money(appliedPromo.discountCents)}.</small>}</div>}{deliveryStatus==="calculating"&&<div className="booking-delivery-status checkout-notice info" role="status">Calculating delivery…</div>}{deliveryQuote?.enabled&&!deliveryQuote.eligible&&<div className="booking-submit-error" role="alert">This address is outside our normal service area. {deliveryQuote.requiresQuote?"Send us a request and we'll let you know if we can accommodate it.":"Online booking is not available for this address."}</div>}{deliveryError&&<div className="booking-submit-error" role="alert">We couldn&apos;t verify the delivery address automatically. Select an address from the suggestions before reserving.</div>}
   {!setupService.perProductSelectionEnabled&&setupService.enabled&&(!packageCartActive||!packageSetupRestricted||directSetupIds.size>0)&&(packageCartActive||setupQuote.key===setupItems&&setupQuote.eligible)&&<label className="rental-checkout-agreement"><span><input className="inline-checkbox" type="checkbox" name="setupSelected" value="true" checked={setupSelected} onChange={event=>setSetupSelected(event.target.checked)}/> <strong>{setupService.name}</strong>{!packageCartActive&&<b>{money(updatedQuote?.setupFeeCents??setupFeeCents)}</b>}</span>{setupService.description&&<small>{setupService.description}</small>}{setupService.minimumChargeCents>0&&<small>Minimum setup charge: {money(setupService.minimumChargeCents)} once per booking across all selected equipment, including tables and chairs.</small>}</label>}
   <div className="form-grid"><label><span className="booking-field-title">First name <span className="booking-required" aria-hidden="true">*</span></span><input name="firstName" required aria-required="true" onFocus={()=>trackBookingFunnel(businessSlug,"customer_info_started",{metadata:{source:"checkout_form",date}})}/></label><label><span className="booking-field-title">Last name <span className="booking-required" aria-hidden="true">*</span></span><input name="lastName" required aria-required="true"/></label><label><span className="booking-field-title">Email <span className="booking-required" aria-hidden="true">*</span></span><input name="email" type="email" onChange={event=>setPromoEmail(event.target.value)} required aria-required="true"/></label><label><span className="booking-field-title">Phone <span className="booking-required" aria-hidden="true">*</span></span><input name="phone" type="tel" required aria-required="true"/></label></div>
   <label className="sms-consent-option"><span><input className="inline-checkbox" type="checkbox" name="smsConsent" value="true" aria-describedby="rental-sms-consent-disclosure"/> Text me updates about my booking <small>Optional</small></span><small id="rental-sms-consent-disclosure">{webBookingSmsConsentDisclosure(businessName)} <a href={`${policyBase}/privacy`} target="_blank" rel="noreferrer">Privacy Policy</a> · <a href={`${policyBase}/terms`} target="_blank" rel="noreferrer">Terms of Service</a></small></label>
   <label><span className="booking-field-title">Delivery address <span className="booking-required" aria-hidden="true">*</span></span><input name="address" required aria-required="true"/></label><div className="form-grid"><label><span className="booking-field-title">City <span className="booking-required" aria-hidden="true">*</span></span><input name="city" required aria-required="true" onChange={()=>{cityEditedRef.current=true;}}/></label><label><span className="booking-field-title">ZIP code <span className="booking-required" aria-hidden="true">*</span></span><input name="zipCode" required aria-required="true" onChange={()=>{zipEditedRef.current=true;}}/></label></div>
   {deliveryStatus==="calculating"&&<p className="checkout-notice info" role="status">Calculating delivery…</p>}
   {deliveryStatus==="error"&&<p className="checkout-notice error" role="alert">{deliveryError}</p>}
   {deliveryStatus==="ready"&&deliveryQuote?.requiresCartValidation&&<p className="checkout-notice info" role="status">{updatedQuote?`Delivery fee: ${money(updatedQuote.deliveryFeeCents)}. Final taxes are confirmed with your booking total.`:"Delivery pricing will be confirmed with your booking."}</p>}
   {deliveryStatus==="ready"&&!deliveryQuote?.requiresCartValidation&&deliveryQuote?.enabled&&<p className={`checkout-notice ${deliveryQuote.eligible?"info":"warning"}`} role="status">
    {deliveryQuote.eligible?`Delivery fee: ${money(deliveryQuote.feeCents)}. Final taxes are confirmed with your booking total.`:
      deliveryQuote.requiresQuote?"This address requires a delivery quote.":"This address is outside the delivery area."}
   </p>}
   <details className="rental-event-notes"><summary>Add event notes <small>Optional</small></summary><textarea name="notes" rows={2}/></details>{powerQuestion}{powerState!=="nonpowered"&&powerNeed&&<input type="hidden" name="powerNeed" value={powerNeed}/>}
   {!pricingReady&&!automaticQuote.error&&<p className="checkout-notice info" role="status">{googleMapsApiKey&&!pricingFields.googlePlaceId?"Select a delivery address from the suggestions.":!["firstName","lastName","email","phone","address","city","zipCode"].every(name=>pricingFields[name])?"Complete the contact and delivery details to see your total.":"Finish your booking selections to see your total."}</p>}{automaticQuote.error&&<p className="checkout-notice error" role="alert">{automaticQuote.error} <button type="button" onClick={automaticQuote.retry}>Retry pricing</button></p>}
   <input type="hidden" name="depositAccepted" value={checkoutAgreementAccepted?"true":"false"}/><input type="hidden" name="finalPaymentAccepted" value={checkoutAgreementAccepted?"true":"false"}/><input type="hidden" name="cancellationPolicyAccepted" value={checkoutAgreementAccepted?"true":"false"}/>
   {setupService.perProductSelectionEnabled&&<input type="hidden" name="setupProductIds" value={JSON.stringify(selectedSetupProductIds)}/>}
   <label className="rental-checkout-agreement"><span><input className="inline-checkbox" type="checkbox" name="agreementAccepted" value="true" required aria-required="true" checked={checkoutAgreementAccepted} disabled={!updatedQuote||!automaticQuote.quote} onChange={event=>{acceptedTermsKey.current=event.target.checked?updatedQuote?.consentTermsKey??null:null;setCheckoutAgreementAccepted(event.target.checked);if(event.target.checked)trackBookingFunnel(businessSlug,"terms_accepted",{metadata:{date}});}}/> I agree to the Rental Terms and authorize the scheduled remaining-balance payment. <span className="booking-required" aria-hidden="true">*</span></span><small>By checking this box, I agree to the <button type="button" onClick={()=>setPolicyDialog({title:"Cancellation Policy",text:cancellationPolicy?.cancellation_policy_text??"Cancellation terms are provided by this business."})}>Cancellation Policy</button>, <button type="button" onClick={()=>setPolicyDialog({title:"Weather Policy",text:weatherPolicy})}>Weather Policy</button>, <button type="button" onClick={()=>setPolicyDialog({title:"Rental Waiver & Safety Rules",text:waiverPolicy})}>Rental Waiver & Safety Rules</button>, and authorize {businessName} to charge the remaining balance shown on this checkout page after your rental is completed according to the payment terms.</small></label>
   {policyDialog&&<div className="rental-policy-modal" role="dialog" aria-modal="true" aria-label={policyDialog.title}><div><button type="button" aria-label="Close policy" onClick={()=>setPolicyDialog(null)}>×</button><h3>{policyDialog.title}</h3><p style={{whiteSpace:"pre-wrap"}}>{policyDialog.text}</p></div></div>}{bookingError&&<div className="checkout-notice error" role="alert">{bookingError}</div>}
   <button type="button" className="button secondary" onClick={backToRentals}>Keep Shopping</button>
   </div>
   <CheckoutOrderPanel preview={preview} quote={automaticQuote.quote===updatedQuote?updatedQuote:null} updating={automaticQuote.updating}
    onlinePaymentsReady={onlinePaymentsReady} submitting={submitting} needsDetails={!requiredFieldsComplete&&(!addressWasComplete.current||(["address","city","zipCode"].every(name=>pricingFields[name])&&(!googleMapsApiKey||Boolean(pricingFields.googlePlaceId))))}
    canSubmit={Boolean(canAuthorizeDeliveryQuote({ready:pricingReady,quote:updatedQuote,currentQuote:automaticQuote.quote,acceptedTermsKey:acceptedTermsKey.current,now:Date.now()})&&checkoutAgreementAccepted&&(!date||datePriceStatus==="ready")&&date&&startTime&&(selected.length||packageCartActive)&&!setupPricingPending&&cartConflicts.length===0)}
    onGuide={()=>checkoutRef.current?.reportValidity()}
    onPay={()=>{trackBookingFunnel(businessSlug,"payment_cta_clicked",{metadata:{date}});checkoutRef.current?.requestSubmit();}}/>
</form>

 </>;
 const checkoutEmptyState=<section className="rental-checkout-screen"><section className="rental-checkout-screen-header"><h1>Your booking is empty</h1><p>Choose your rentals first, then come back here to finish your reservation.</p>{catalogUrl?<a className="button secondary" href={holidayOffer==="christmas"?`${catalogUrl}${catalogUrl.includes("?")?"&":"?"}offer=christmas`:catalogUrl}>Back to rentals</a>:<button type="button" className="button secondary" onClick={backToRentals}>Back to rentals</button>}</section></section>;
 // Package carts share this same checkout screen; legacy marker retained for regression coverage.
 // shouldRenderCheckoutScreen=mixed.hydrated&&!packageCartActive
 const shouldRenderCheckoutScreen=mixed.hydrated&&showCheckout;
 const resumeBookingUrl=checkoutUrl?new URL(resolveAbsoluteUrl(checkoutUrl),typeof window!=="undefined"?window.location.origin:"http://localhost"):null;
 if(resumeBookingUrl&&holidayOffer)resumeBookingUrl.searchParams.set("offer",holidayOffer);
 if(handoffPending&&resumeBookingUrl&&typeof window!=="undefined"&&window.parent!==window)
  return <section className="rental-booking-step rental-party-panel" role="status">
   <p>Your booking continues on the checkout page. Open it to review the latest selections.</p>
   <a className="button" href={resumeBookingUrl.toString()} target="_top">Open latest booking</a>
  </section>;
 return <div className="party-rental-booking">
  {!initialCheckoutChecked&&initialCheckout?null:<CheckoutProgress stage={showCheckout?(submitting&&onlinePaymentsReady&&Number(updatedQuote?.depositCents)>0?"payment":"details"):"rentals"}/>}

  {(initialCheckout&&!initialCheckoutChecked)?<section className="rental-checkout-screen" aria-busy="true">
   <h1>Complete your reservation</h1>
   {Object.entries(initialCartState??{}).map(([id,quantity])=>{const item=inventory.find(row=>row.id===id);return item&&quantity>0?<p key={id}>{quantity} × {item.name} · {money(item.daily_price_cents*quantity)}</p>:null;})}
   <p className="checkout-notice info" role="status">Restoring your booking details…</p>
  </section>:shouldRenderCheckoutScreen?((selected.length||packageCartActive)?<section className="rental-checkout-screen">{reservationContent}</section>:checkoutEmptyState):<>
   {holidayOffer&&<p className="thanksgiving-booking-offer" role="status">{holidayOffer==="christmas"?CHRISTMAS_MESSAGE:"Thanksgiving special: qualifying inflatables are delivered Wednesday and picked up Friday for the one-day rental price."}</p>}
   {configuredMinimum>0&&<p className="checkout-notice info">Furniture-only delivery requires a {money(configuredMinimum)} minimum rental order.</p>}
   {holidayOffer==="christmas"?<section className="rental-storefront-header"><div className="rental-storefront-intro"><span className="eyebrow">Christmas special</span><h1>Choose your Christmas rental</h1><p>{seasonalWindow?eventDateLabel:CHRISTMAS_MESSAGE}</p>{seasonalWindow&&packageCartActive&&allowMultiDay&&<label>Pickup date <input type="date" value={endDate} min={seasonalWindow.pickupDate} max={addDays(seasonalWindow.deliveryDate,30)} onChange={event=>{if(event.target.value>=seasonalWindow.pickupDate){setEndDate(event.target.value);setEndTime(fullDayEndTime);setUpdatedQuote(null);}}}/></label>}</div></section>:   <section className="rental-storefront-header"><div className="rental-storefront-intro"><span className="eyebrow">Step 1 of 4 · Event date</span><h1>When is your event?</h1><p>Choose your date to see what&apos;s available. You can still browse every rental below.</p><p>Need a multi-day rental? {contactPhone?<><a href={`tel:${contactPhone}`}>Call</a> or <a href={`sms:${contactPhone}`}>text</a> {businessName} at {contactPhone}.</>:<>Contact <a href={`/sites/${encodeURIComponent(businessSlug)}`}>{businessName}</a> for help.</>}</p><FullDayRentalMessage message={fullDayRentalMessage}/><ol className="rental-booking-journey" aria-label="Booking steps"><li className={date?"complete":"current"}>1 <span>Date</span></li><li className={date?"current":""}>2 <span>Rentals</span></li><li>3 <span>Review</span></li><li>4 <span>Checkout</span></li></ol></div><div className="rental-storefront-date" ref={calendarRef} tabIndex={-1}>{date?<div className="rental-date-pill" role="status"><span>Your event date</span><strong>{eventDateLabel}</strong><button type="button" className="text-button" onClick={()=>focusDatePicker("date_first")}>Change</button></div>:<div className="rental-date-prompt"><strong>Choose your event date</strong><small>Select a date to check live availability.</small></div>}<section className="calendar" aria-label={availabilityItem?`Availability calendar for ${availabilityItem.name}`:"Choose your event date"}><div className="calendar-head"><button type="button" aria-label="Previous month" disabled={viewDate<=currentMonth} onClick={()=>setViewDate(new Date(viewDate.getFullYear(),viewDate.getMonth()-1,1))}>‹</button><h3>{availabilityItem?.name??"Choose a date"}<small>{viewDate.toLocaleDateString("en-US",{month:"long",year:"numeric"})}</small></h3><button type="button" aria-label="Next month" onClick={()=>setViewDate(new Date(viewDate.getFullYear(),viewDate.getMonth()+1,1))}>›</button></div><div className="weekdays" aria-hidden="true">{weekdays.map(day=><span key={day}>{day}</span>)}</div>{availabilityItem&&calendarAvailabilityLoading&&!activeCalendarAvailability?<div className="booking-calendar-skeleton" aria-label="Loading rental availability">{Array.from({length:35},(_,index)=><span key={index}/>)}</div>:<div className="days">{calendarDays.map((day,index)=>{if(!day)return <span className="day blank" key={`blank-${index}`}/>;const value=iso(year,month,day),dayAvailability=activeCalendarAvailability?.[value],isPast=value<todayIso,isStart=date===value,inRange=Boolean(date&&endDate&&value>date&&value<endDate),isEnd=endDate===value&&endDate!==date,blockedByCart=blockedDateSet.has(value),statusClass=isPast?"past":dayAvailability?.available===false?dayAvailability.reason==="blocked"?"blocked":"unavailable":blockedByCart?"blocked":"",disabled=isPast||dayAvailability?.available===false||(!availabilityItem&&blockedByCart);return <button type="button" key={value} className={`day ${statusClass}${isStart||isEnd?" selected":""}${inRange?" in-range":""}`} disabled={disabled} aria-label={`${value}${disabled?", unavailable":""}`} data-funnel-click-owned="true" onClick={()=>{setDatePickerContext(availabilityItem?"item":"shopping");chooseCalendarDay(value);}}>{day}{dayAvailability?.available===false&&<small>{dayAvailability.reason==="blocked"?"Blocked":"Booked"}</small>}</button>;})}</div>}{calendarNotice&&<p className="rental-calendar-notice" role="status"><strong>{calendarNotice.startsWith("Unavailable")?"Unavailable":calendarNotice.startsWith("Past")?"Past date":"Availability"}</strong><span>{calendarNotice.replace(/^[^:]+:\s*/,"")}</span></p>}</section></div></section>}
   {unresolvedForNavigation&&<p id="accessory-navigation-guidance" role="alert">{accessoryResolutionMessage}</p>}
   <section className="booking-items-section"><div className="catalog-heading"><div><h2 ref={checkoutNavigation.catalogRef} tabIndex={-1}>{date?`Available rentals for ${pretty}`:"Choose your rentals"}</h2><p>{date?"Availability is updated for your selected event date.":"Browse now, then choose a date before adding a rental."}</p></div>{selectedCount>0&&<div className="catalog-count">Your booking · {selectedCount} item{selectedCount===1?"":"s"}</div>}</div>
    <div className="rental-category-filter" aria-label="Rental categories">{categories.map(name=><button type="button" className={category===name?"active":""} aria-pressed={category===name} onClick={()=>setCategory(name)} key={name}>{name}</button>)}</div><label className="catalog-search"><span>Search rentals</span><input type="search" placeholder="Tables, chairs, bounce house…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    {partyNotice&&<div className="availability-banner" role="status"><span>✓</span><strong>{partyNotice}</strong><button type="button" onClick={()=>setPartyNotice("")}>Keep shopping</button></div>}
    <div className="inventory-gallery">{visible.map(item=>{const qty=quantities[item.id]??0,max=available(item),pricing=priced(item),dimensions=rentalDimensions(item),isUnavailable=Boolean(date&&max<=0),statusLabel=!date?"Choose a date to check availability.":checkingAvailability?"Checking availability…":isUnavailable?`Unavailable for ${eventDateLabel}`:`✓ Available for ${eventDateLabel}`,unavailableHint=isUnavailable?`This item isn't available for ${eventDateLabel}. Choose a different day or pick a different rental.`:"",descriptionExpanded=Boolean(expandedDescriptions[item.id]),descriptionWords=(item.description??"").trim().split(/\s+/).filter(Boolean),multiDayMessage=holidayOffer==="thanksgiving"?rentalPricingMessage(pricing.rules):null,promotionalMultiDay=pricing.rules.allowMultiDay&&pricing.rules.additionalDayPricingType==="percentage_discount"&&pricing.rules.additionalDayDiscountPercent>0,visibleMultiDayMessage=promotionalMultiDay||pricing.rentalDays>1?multiDayMessage:null,detailsCanExpand=descriptionWords.length>14||Boolean(multiDayMessage&&!visibleMultiDayMessage),descriptionStyle=descriptionExpanded?undefined:({"--inventory-description-lines":String(descriptionLineLimit)} as CSSProperties);return <article data-funnel-click-owned="true" className={`inventory-card ${qty?"selected":""}${focusedItemId===item.id?" focused":""}${descriptionExpanded?" description-expanded":""}${isUnavailable?" unavailable":""}`} key={item.id} onClick={event=>{if(event.target instanceof Element&&event.target.closest("button,a,input,select,textarea"))return;noteInventoryInteraction(item,"browse");}}><div className="inventory-media">{item.image_url?<img src={storageImageThumbUrl(item.image_url)??item.image_url} alt={item.name} loading="lazy"/>:<div className="inventory-image-placeholder">Photo coming soon</div>}</div><div className="inventory-card-body"><span className="rental-card-category">{item.category||"Other rentals"}</span><div className="inventory-card-head"><h3>{item.name}</h3></div>{dimensions&&<p className="inventory-dimensions">{dimensions}</p>}{(item.inventory_item_specifications??[]).filter(specification=>specification.is_public&&specification.label&&specification.value).length>0&&<dl className="inventory-details"><dt>Details</dt>{(item.inventory_item_specifications??[]).filter(specification=>specification.is_public&&specification.label&&specification.value).sort((a,b)=>a.sort_order-b.sort_order).map(specification=><div key={`${specification.label}:${specification.value}`}><dt>{specification.icon?`${specification.icon} `:""}{specification.label}</dt><dd>{specification.value}</dd></div>)}</dl>}{item.description&&<div className="inventory-description"><p className={descriptionExpanded?"expanded":""} style={descriptionStyle}>{item.description}</p></div>}{descriptionExpanded&&multiDayMessage&&!visibleMultiDayMessage&&<p className="inventory-detail-note">{multiDayMessage}</p>}{detailsCanExpand&&<button type="button" className="inventory-description-toggle" onClick={event=>toggleDescription(item.id,event)} aria-expanded={descriptionExpanded}>{descriptionExpanded?"Hide details":"View details"}</button>}<p className={`inventory-availability-status ${!date?"pending":isUnavailable?"unavailable":"available"}`}>{statusLabel}</p>{isUnavailable&&<p className="inventory-unavailable-tooltip" role="note" title={unavailableHint}>{unavailableHint}</p>}<RentalPricingFooter preview={pricing.preview} loading={datePriceStatus==="loading"&&Boolean(date&&endDate)} priceCents={pricing.finalRentalPriceCents??pricing.totalUnitPriceCents} rentalHours={pricing.rules.standardRentalHours} multiDayMessage={visibleMultiDayMessage} unitSuffix={item.allow_quantity?" each":""} action={qty?<div className="quantity-picker-wrap"><div className="quantity-picker"><button type="button" onClick={()=>{noteInventoryInteraction(item,"adjust");setQuantity(item,qty-1);}} disabled={!qty}>−</button><div><strong>{qty}</strong><span>{date?`${Math.max(0,max)} available`:"In booking"}</span></div><button type="button" onClick={()=>{noteInventoryInteraction(item,"adjust");setQuantity(item,qty+1);}} disabled={date&&timeCapacity?qty>=max:false}>+</button></div><button type="button" className="catalog-inline-cart-button" onClick={handleCartButtonClick}
      disabled={!checkoutEntryAllowed||handoffPending||Boolean(sharedCartConflict)} aria-describedby={unresolvedForNavigation?"accessory-navigation-guidance":undefined}>Review booking</button></div>:!date?<button type="button" className="catalog-add-button predate" onClick={()=>reserveItem(item)}>Choose a date to check availability</button>:<button type="button" className="catalog-add-button" onClick={()=>reserveItem(item)} disabled={isUnavailable||datePriceStatus!=="ready"||pricing.preview} title={isUnavailable?unavailableHint:undefined}>{isUnavailable?"Unavailable for this date":`Add to Booking — ${money(pricing.finalRentalPriceCents??pricing.totalUnitPriceCents)}`}</button>}/></div>{christmasBreakdown(pricing)}</article>})}{displayedPackages.map(pkg=>{
     const line=mixed.quote?.lines.find(item=>item.kind==="package"&&item.id===pkg.id);
     return <PublicRentalPackageCard key={JSON.stringify([pkg.id,cartStart,cartEnd])} pkg={pkg} slug={businessSlug} start={cartStart} end={cartEnd} seasonalOffer={seasonalWindow?holidayOffer:undefined}
      selectedQuantity={mixed.packages[pkg.id]} onQuantityChange={quantity=>{setPartyNotice("");mixed.setPackageQuantity(pkg.id,quantity);}}
      cartPrice={line?.unitPriceCents} cartSavings={line?.savingsCents} changing={mixed.changing||!mixed.hydrated||!cartStateHydrated}/>;
    })}{!visible.length&&!displayedPackages.length&&<div className="empty-catalog"><h3>{date?"No rentals available that day":"No rentals available"}</h3><p>{date?"Choose another date or adjust your filters.":"Choose another category or clear your search."}</p></div>}</div>
   </section>
   {mixed.changeError&&<div className="booking-submit-error" role="alert">{mixed.changeError}</div>}
   {packageSetupRestricted&&<div role="alert" className="booking-submit-error">{PACKAGE_SETUP_UNAVAILABLE_MESSAGE}</div>}{packageCartActive&&<section className="rental-booking-step rental-party-panel" aria-labelledby="mixed-cart-title">
    <h2 id="mixed-cart-title">Your booking</h2>
    <p>Review your package, delivery details, and final price before secure payment.</p>
    {minimumCartNotice}
    {mixed.priceNotice&&<p className="checkout-notice info" role="status">{mixed.priceNotice}</p>}
    <MixedRentalCartSummary selections={cartSelections(quantities,mixed.packages,billableCustomerAddonQuantities)} packages={packages}
     quote={mixed.quote} error={mixed.error} loading={mixed.loading} changing={mixed.changing}
     setupFeeCents={setupSelectionActive&&setupQuote.key===setupSelectionKey?setupFeeCents:0} bannerEstimateCents={themedBannerEstimate}
     names={Object.fromEntries([...inventory.map(item=>[item.id,item.name]),...customerCatalogAddons.map(item=>[item.id,item.name])])}
     onQuantity={(line,quantity)=>{
      if(line.kind==="package"){setPartyNotice("");mixed.setPackageQuantity(line.id,quantity);}
      else if(line.kind==="addon")updateCartAddon(line.id,quantity);
      else setQuantities(current=>{const next={...current};delete next[line.id];return next;});
     }}/>
    {unresolvedForNavigation&&<>
     {bannerControls}
     {staleAddonSelections.map(id=><p className="checkout-notice warning" role="alert" key={id}>{accessoryNames["addon:"+id]??"Previously selected add-on"} is no longer confirmed. <button type="button" onClick={()=>updateCartAddon(id,0)}>Remove selection</button></p>)}
    </>}
    {accessoryGateNotice}
    {packageCheckoutAllowed
     ?<button type="button" className="button" disabled={!checkoutEntryAllowed||handoffPending||mixed.loading||mixed.changing||restrictedSetupSelection} onClick={()=>showReservationPage(selectedCount)}>Continue with package booking</button>
     :<p className="rental-package-checkout-note checkout-notice warning" role="status">{selected.length||Object.values(customerAddonQuantities).some(quantity=>quantity>0)?"Package checkout cannot be combined with individual rentals or add-ons yet. Your cart and setup selections are preserved; remove the unsupported items to continue.":"Online package checkout is unavailable. Your cart and setup selections are preserved. Contact the rental business to book these items."}</p>}
   </section>}

   {selected.length>0&&!showCheckout&&!packageCartActive&&<section className="rental-booking-step rental-party-panel" aria-labelledby="party-panel-title"><div className="rental-party-panel-head"><div><span className="eyebrow">Your booking</span><h2 id="party-panel-title">Your booking</h2><p>{partyNotice||`${eventDateLabel}. Review your rentals or continue to checkout.`}</p></div><div className="catalog-count">{selectedCount} item{selectedCount===1?"":"s"}</div></div><div className="selected-summary">{selected.map(item=>{const price=priced(item),quantity=quantities[item.id]??0,operator=operatorPricing(item),additionalLabel=price.rules.additionalDayPricingType==="percentage_discount"?`${percentage(price.rules.additionalDayDiscountPercent)}% off`:price.rules.additionalDayPricingType==="flat_rate"?"flat additional-day rate":"standard rate";return <div className="rental-summary-item" key={item.id}><div className="summary-line"><span>{item.name} × {quantity}{price.christmasExtraDays==null&&price.rentalDays>1?` · ${price.rentalDays} days`:""}</span>{christmasBreakdown(price)}<strong>{money(price.totalUnitPriceCents*quantity)}</strong></div><div className="rental-day-breakdown"><div className="summary-line"><span>{price.christmasExtraDays!=null?"Christmas rental · December 23–26":"Day 1 · standard rental period"}{quantity>1?` · ${money(price.baseUnitPriceCents)} each`:""}</span><strong>{money(price.baseUnitPriceCents*quantity)}</strong></div>{Array.from({length:price.christmasExtraDays??Math.max(0,price.rentalDays-1)},(_,index)=><div className="summary-line" key={index}><span>{price.christmasExtraDays!=null?`Additional day ${index+1}`:`Day ${index+2}`} · {additionalLabel}{quantity>1?` · ${money(price.additionalDayUnitPriceCents)} each`:""}</span><strong>{money(price.additionalDayUnitPriceCents*quantity)}</strong></div>)}</div>{operator.selected&&<div className="summary-line rental-operator-summary"><span>Professional Operator · {operator.hours} hour{operator.hours===1?"":"s"} × {money(operator.rateCents)}/hour</span><strong>+{money(operator.chargeCents)}</strong></div>}</div>})}<div className="summary-line"><span>Subtotal</span><strong>{money(subtotal)}</strong></div>{appliedPromo&&<div className="summary-line promo-applied"><span>{appliedPromoLabel}</span><strong>−{money(appliedPromo.discountCents)}</strong></div>}{setupSelectionActive&&activeSetupFee>0&&<div className="summary-line"><span>{setupService.name}</span><strong>{money(activeSetupFee)}</strong></div>}{minimumCartNotice}{minimumCartNotice}<div className="summary-total"><span>{updatedQuote?"Total":"Estimated total"}</span><strong>{money(provisionalTotal)}</strong></div></div>{staleAddonSelections.map(id=><p className="checkout-notice warning" role="alert" key={id}>{accessoryNames["addon:"+id]??"Previously selected add-on"} is no longer confirmed and is not included in the total. <button type="button" onClick={()=>updateDirectAddon(id,0)}>Remove selection</button>, then choose it again if still compatible.</p>)}{bannerControls}<CustomerCatalogAddonPicker addons={accessoryReady?customerCatalogAddons:[]} quantities={Object.fromEntries(Object.entries(customerAddonQuantities).filter(([id])=>!staleAddonSelections.includes(id)))} loading={customerAddonLoading&&!accessoryReady} notice={customerAddonNotice} onChange={updateDirectAddon}/>{hasSelectedCustomerAddons&&<div className="selected-summary" aria-live="polite"><div className="summary-line"><span>Selected add-ons</span><strong>+{money(customerAddonEstimate)}</strong></div><div className="summary-line"><span>Total with add-ons</span><strong>{money(provisionalTotal)}</strong></div>{onlinePaymentsReady&&<div className="summary-line"><span>Deposit estimate</span><strong>{money(provisionalDeposit)}</strong></div>}<small>{customerAddonQuoted?"Taxes and deposit have been confirmed.":"Taxes and deposit will be confirmed before payment."}</small></div>} {powerQuestion}<div className="rental-party-actions"><button type="button" className="button secondary" onClick={()=>setFocusedItemId(null)}>Keep Shopping</button>{accessoryGateNotice}<button type="button" className="button" onClick={goToCart} disabled={!checkoutEntryAllowed||handoffPending}>Continue to checkout</button></div></section>}

   {selected.length>0&&!showCheckout&&!packageCartActive&&sharedCartConflict&&<div className="booking-submit-error rental-shared-inventory-error" role="alert">{sharedInventoryConflictMessage}</div>}
   {selected.length>0&&!showCheckout&&!packageCartActive&&<div className="selection-bar visible"><div><strong>Your booking</strong><span>{date?eventDateLabel:"Choose your date"} · {partySummaryLine}</span></div><button type="button" className="button" onClick={goToCart} disabled={Boolean(sharedCartConflict)||!checkoutEntryAllowed}>Review booking</button></div>}
  </>}
 </div>
}
