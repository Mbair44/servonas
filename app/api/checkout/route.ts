import {verifyLiveWebsiteBooking} from "@/lib/website-builder/booking-server";
import {scheduleBookingPush} from "@/lib/bookingPush/schedule";
import {checkoutOrderSummary,rentalOrderSummaryLines,type OrderSummaryLine} from "@/lib/checkoutOrderSummary";
import {bindTenantTaxLifecycle,loadTenantTaxEligibility} from "@/lib/taxLifecycle/accepted";
import {notifyCheckoutTaxReview} from "@/lib/checkoutTaxNotification";
import {loadBannerMatches} from "@/lib/themedBannerEligibility";
import {loadElectricalSnapshot,saveBookingElectricalSnapshot} from "@/lib/electricalConfiguration";
import {CheckoutTiming} from "@/lib/checkoutTiming";
import {calculateBookingTax,type BookingTaxLine} from "@/lib/bookingTax";
import {bookingTaxProvider,logInactiveBookingTaxSettings} from "@/lib/bookingTaxProvider";
import {resolveRentalStripeTaxCode,resolveStripeTaxClassification,resolveCatalogAddonTaxClassification,TaxClassificationConfigurationError} from "@/lib/stripeTaxCodes";
import {bookingTaxLineDiagnostics} from "@/lib/bookingTaxDiagnostics";
import type {BusinessTaxSettings} from "@/lib/financial/tax";
import {resolveRentalDatePrice} from "@/lib/rentalDatePricing";
import {cancellationPolicyError} from "@/lib/cancellationPolicy";
import {DEFAULT_WEATHER_POLICY,DEFAULT_RENTAL_WAIVER_POLICY} from "@/lib/rentalPolicies";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {resolveGoogleAddress} from "@/lib/googleAddress";
import {verifyCheckoutPlace} from "@/lib/checkoutGooglePlace";
import {ensureRentalBookingJob} from "@/lib/rentalBookingJob";
import {sendRentalBookingBusinessNotification,sendRentalBookingConfirmationEmail} from "@/lib/communications/rentalBookingEmailService";
import {sendRentalBookingConfirmationSms} from "@/lib/communications/rentalBookingConfirmationSms";
import {zonedDateTimeToUtc} from "@/lib/bookingTime";
import {validateRentalPromo} from "@/lib/discounts";
import {calculateRentalCalendarDays,resolveRentalPricingRules,resolveRentalDurationRules,rentalDurationAdjustment} from "@/lib/rentalPricing";
import {operatorCharge} from "@/lib/rentalOperators";
import {ensureCheckoutAttributionSession,recordBookingFunnelEvent,snapshotBookingAttribution,validSessionId} from "@/lib/bookingFunnel";
import {deliveryQuoteMessage,quoteBusinessDelivery,quoteBusinessDeliveryReadOnly,type DeliveryQuote} from "@/lib/deliveryQuote";
import {checkoutQuoteFingerprint,issueCheckoutQuoteToken,mixedConsentTermsKey,verifyCheckoutQuoteToken} from "@/lib/checkoutQuoteToken";
import type {VerifiedGoogleAddress} from "@/lib/googleAddress";
import {WEB_BOOKING_SMS_CONSENT_VERSION,webBookingSmsConsentDisclosure} from "@/lib/smsConsent";
import {resolveTenantCheckoutReturnOrigin} from "@/lib/tenantCheckoutOrigin";
import {allocateBundleRevenue,resolveRentalBundle} from "@/lib/rentalBundleResolver";
import {eligibleCustomerAddons} from "@/lib/customerAddonEligibility";
import {rentalOfferPricingContext,applyRentalOfferPrice,assertPublicRentalPeriod} from "@/lib/thanksgivingRentalOffer";
import {rentalPowerRequirement} from "@/lib/rentalPower";
import {rentalPublicPaymentPolicy,rentalPaymentModeFromDepositPercent} from "@/lib/rentalPaymentPolicy";
import {persistPaymentAllocation,associatePaymentAllocationCheckout} from "@/lib/pricing/persistPaymentAllocation";
import {preparePlatformFee} from "@/lib/pricing/platformFeeEngine";
import {resolveRentalDeliveryPricing} from "@/lib/rentalDeliveryPricing";
import {verifyCheckoutDeliveryAddress} from "@/lib/checkoutDeliveryAddress";
import {classifyRentalDelivery,rentalDeliveryRuleFromRows} from "@/lib/rentalDeliveryRules";
import {calculateSetupServiceFee,groupSetupQuantities,readAcceptedRentalSetup,RENTAL_SETUP_SERVICE_ID} from "@/lib/rentalSetupService";
import {POST as mixedCheckoutPost} from "@/app/api/public-booking/[businessSlug]/mixed-cart/checkout/route";
import {setupServicePerProductSelectionEnabledForBusiness} from "@/lib/setupCheckoutGate";
import {attachSetupFinancialSnapshot} from "@/lib/financial/setupCheckoutAdapter";
import {setupServiceCheckoutEnabledForBusiness} from "@/lib/setupCheckoutGate";
import {checkoutAttemptId,logCheckoutStage} from "@/lib/checkoutObservability";

type RequestedItem = { inventoryItemId?: string; quantity?: number };
type RequestedOperator = { inventoryItemId?: string; selected?: boolean };
type RequestedOption = { inventoryItemId?: string; optionId?: string; choiceId?: string };
type RequestedCustomerAddon = { catalogId?: string; quantity?: number };
type RequestedThemedBanner = { bannerId?: string; inventoryItemId?: string };
type CopperStatePowerNeed = "electricity" | "generator_request" | "unsure";
type BundleSelections = { groupItems?: Record<string,string[]>; addonItems?: string[] };
type CheckoutBody = {
  action?: "quote"|"submit";
  quoteToken?:string;
  checkoutAttemptId?: string;
  setupSelected?: boolean|string;
  setupProductIds?: string[]|string;
  cancellationPolicyAccepted?:boolean|string;
  cancellationPolicyText?:string;
  weatherPolicyText?:string;
  rentalWaiverPolicyText?:string;
  businessSlug?: string;
  websiteBookingProof?:string;
  acceptedTotalCents?: number;
  acceptedDepositCents?: number;
  items?: RequestedItem[];
  selections?: unknown;
  mixedAcceptance?: { quote: Record<string, unknown>; identity: string; expiresAt: number; identityDiagnostics?: Record<string,string> };
  bundleId?: string;
  bundleSelections?: BundleSelections;
  rentalDate?: string;
  rentalEndDate?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  smsConsent?: string | boolean;
  address?: string;
  city?: string;
  zipCode?: string;
  startTime?: string;
  endTime?: string;
  notes?: string;
  powerNeed?: CopperStatePowerNeed;
  agreementAccepted?: string | boolean;
  depositAccepted?: string | boolean;
  finalPaymentAccepted?: string | boolean;
  googlePlaceId?: string;
  promoCode?: string;
  operators?: RequestedOperator[];
  options?: RequestedOption[];
  customerCatalogAddons?: RequestedCustomerAddon[];
  customerAddonRequestKey?: string;
  themedBannerSelections?: RequestedThemedBanner[]|string;
  themedBannerRequestKey?: string;
  attributionSessionId?: string;
  attribution?: unknown;
  additionalHours?: number;
  overnight?: boolean;
  offer?: string;
};

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function quantityExceeds(quantity:number,maximum:number){return !Number.isSafeInteger(quantity)||quantity<1||quantity>maximum;}

export async function POST(request: Request) {
  const timing=new CheckoutTiming("checkout_quote");
  let attemptId=checkoutAttemptId(request.headers.get("x-checkout-attempt-id"));
  logCheckoutStage("request_started",{attemptId});
  try {
    const body = (await request.json()) as CheckoutBody;
    if(body.websiteBookingProof!==undefined&&(!hasText(body.businessSlug)||
      !await verifyLiveWebsiteBooking(body.websiteBookingProof,body.businessSlug!.trim())))
      return NextResponse.json({error:"This website booking link has expired. Open booking from the website again."},{status:409});
    const quoteOnly=body.action==="quote";
    if(body.action!==undefined&&body.action!=="quote"&&body.action!=="submit")
      return NextResponse.json({error:"Invalid checkout action."},{status:400});
    attemptId=checkoutAttemptId(request.headers.get("x-checkout-attempt-id")??body.checkoutAttemptId??attemptId);
    if (body.setupSelected !== undefined && ![true,false,"true","false"].includes(body.setupSelected)) {
      return NextResponse.json({ error: "Invalid setup selection." }, { status: 400 });
    }
    if (body.selections !== undefined) {
      if (!quoteOnly && body.agreementAccepted !== true && body.agreementAccepted !== "true")
        return NextResponse.json({error:"Please accept the rental agreement and safety rules."},{status:400});

      if (!hasText(body.businessSlug)) return NextResponse.json({error:"The booking page could not be identified."},{status:400});
      const destination={address:body.address,city:body.city,zipCode:body.zipCode,formattedAddress:body.address};
      const mixedBody={powerNeed:body.powerNeed,...body,setupSelected:body.setupSelected===undefined?undefined:body.setupSelected===true||body.setupSelected==="true",start:`${body.rentalDate}T${body.startTime}`,end:`${body.rentalEndDate}T${body.endTime}`,action:"quote",destination};
      const cookie=request.headers.get("cookie")??"";
      const postMixed=(payload:Record<string,unknown>)=>mixedCheckoutPost(new Request(request.url,{
        method:"POST",headers:{"content-type":"application/json",cookie,"x-checkout-attempt-id":attemptId},body:JSON.stringify(payload),
      }),{params:Promise.resolve({businessSlug:body.businessSlug!})});
      if(quoteOnly||!body.mixedAcceptance){
        const response=await postMixed(mixedBody);
        if(!response.ok)return response;
        const {quote,identity,expiresAt,checkoutSessionId,identityDiagnostics}=await response.json();
        const outerResponse=NextResponse.json({subtotalCents:quote.subtotalCents,discountCents:quote.discountCents,deliveryFeeCents:quote.deliveryFeeCents,
          taxCents:quote.taxCents,totalCents:quote.totalCents,depositCents:quote.depositCents,remainingBalanceCents:quote.remainingBalanceCents,
          displayMode:quote.snapshot.settings.displayMode,orderSummary:quote.orderSummary,expiresAt,requiresPriceReview:true,
          setupFeeCents:readAcceptedRentalSetup(quote.snapshot)?.feeCents??0,consentTermsKey:mixedConsentTermsKey(quote),mixedAcceptance:{quote,identity,expiresAt,identityDiagnostics}},
          {headers:{"Set-Cookie":response.headers.get("set-cookie")??"","Cache-Control":"no-store",...(response.headers.get("server-timing")?{"Server-Timing":response.headers.get("server-timing")!}:{})}});
        if(typeof checkoutSessionId==="string"&&/^[a-f0-9-]{36}$/i.test(checkoutSessionId))
          outerResponse.cookies.set("servonas-mixed-checkout",checkoutSessionId,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:1800,path:"/"});
        return outerResponse;
      }
      const {quote,identity,expiresAt,identityDiagnostics}=body.mixedAcceptance;
      if(!quote||!hasText(identity)||!Number.isSafeInteger(expiresAt)||
        body.acceptedTotalCents!==quote.totalCents||body.acceptedDepositCents!==quote.depositCents)
        return NextResponse.json({error:"Review the current checkout quote before continuing."},{status:409});
      const setup=readAcceptedRentalSetup(quote.snapshot);
      if(Boolean(setup?.selected)!==Boolean(mixedBody.setupSelected))
        return NextResponse.json({error:"Review the current setup selection before continuing."},{status:409});
      const response=await postMixed({...mixedBody,action:"submit",quote,identity,expiresAt,identityDiagnostics});
      const result=await response.json();
      if(!response.ok)return NextResponse.json(result,{status:response.status});
      return NextResponse.json({...result,totalCents:quote.totalCents,setupService:setup,
        ...(result.status==="finalized"&&!result.url?{paymentMode:"invoice_later"}:{})},
        {headers:{"Cache-Control":"no-store",...timing.headers()}});
    }
    const required: Array<[keyof CheckoutBody, string]> = [
      ["rentalDate", "rental date"], ["rentalEndDate", "rental end date"], ["firstName", "first name"], ["lastName", "last name"],
      ["email", "email"], ["phone", "phone"], ["address", "delivery address"], ["city", "city"],
      ["zipCode", "ZIP code"], ["startTime", "event start time"], ["endTime", "event end time"],
    ];
    for (const [key, label] of required) {
      if (quoteOnly&&["firstName","lastName","phone"].includes(key))continue;
      if (!hasText(body[key])) return NextResponse.json({ error: `Please enter your ${label}.` }, { status: 400 });
    }

    const requestedItems = Array.isArray(body.items)
      ? body.items
          .filter((item) => hasText(item.inventoryItemId) && Number.isInteger(item.quantity) && Number(item.quantity) > 0)
          .map((item) => ({ inventoryItemId: item.inventoryItemId!.trim(), quantity: Number(item.quantity) }))
      : [];
    if (requestedItems.length === 0&&!hasText(body.bundleId)) return NextResponse.json({ error: "Please choose at least one rental item." }, { status: 400 });
    if (new Set(requestedItems.map((item) => item.inventoryItemId)).size !== requestedItems.length) {
      return NextResponse.json({ error: "The same rental item cannot appear more than once." }, { status: 400 });
    }
    if (!quoteOnly && body.agreementAccepted !== "true" && body.agreementAccepted !== true) return NextResponse.json({ error: "Please accept the rental agreement and safety rules." }, { status: 400 });

    let verifiedDestination:VerifiedGoogleAddress|null=null;
    try{
      verifiedDestination=await timing.measure("address",()=>verifyCheckoutDeliveryAddress(String(body.businessSlug??"checkout"),body,body.googlePlaceId));
    }catch{
      return NextResponse.json({error:"Delivery address verification is temporarily unavailable."},{status:503});
    }
    if(!verifiedDestination)return NextResponse.json({error:"Confirm the current delivery address before continuing."},{status:400});
    body.address=verifiedDestination.streetAddress;
    body.city=verifiedDestination.city;
    body.zipCode=verifiedDestination.postalCode;
    timing.mark("address_validation");
    body.city=body.city!.trim().replace(/\s+/g," ").slice(0,120);
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const supabase = getSupabaseAdmin();
    if (!supabase) return NextResponse.json({ error: "Booking is temporarily unavailable." }, { status: 503 });

    const {data: publicBooking}=hasText(body.businessSlug)
      ? await supabase.from("booking_settings").select("business_id,rental_deposit_percent,timezone,standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type,additional_day_discount_percent,additional_day_flat_rate_cents,max_rental_days,allow_extended_rental,additional_hour_price_cents,overnight_available,overnight_price_cents").ilike("public_slug",body.businessSlug.trim()).eq("enabled",true).maybeSingle()
      : {data:null};
    if(body.websiteBookingProof!==undefined&&(!publicBooking||
      !await verifyLiveWebsiteBooking(body.websiteBookingProof,body.businessSlug!.trim(),publicBooking.business_id)))
      return NextResponse.json({error:"Website booking identity changed. Open booking again."},{status:409});
    const {data: business}=publicBooking
      ? await supabase.from("businesses").select("id,slug,name").eq("id",publicBooking.business_id).eq("industry_profile","party_rental").eq("is_deleted",false).maybeSingle()
      : {data:null};
    if(!business)return NextResponse.json({error:"This party-rental booking page is unavailable."},{status:404});
    if(body.offer==="christmas"&&hasText(body.bundleId))return NextResponse.json({error:"Christmas package checkout is not yet available."},{status:409});
    let resolvedBundle:ReturnType<typeof resolveRentalBundle>|null=null;
    let bundleSnapshot:Record<string,unknown>|null=null;
    if(hasText(body.bundleId)){
      if(requestedItems.length)return NextResponse.json({error:"Bundle equipment is selected by the package."},{status:400});
      const {data:bundle}=await supabase.from("rental_bundles").select("id,business_id,name,slug,status,weekday_price_cents,weekend_price_cents,allow_promotional_discounts,description").eq("id",body.bundleId.trim()).eq("business_id",business.id).eq("status","published").maybeSingle();
      if(!bundle)return NextResponse.json({error:"This bundle is not available."},{status:404});
      const [{data:groups},{data:addons}]=await Promise.all([
        supabase.from("rental_bundle_groups").select("id,selection_mode,min_selections,max_selections,rental_bundle_group_items(inventory_item_id,quantity,upgrade_price_cents)").eq("bundle_id",bundle.id).eq("business_id",business.id).order("sort_order"),
        supabase.from("rental_bundle_addons").select("inventory_item_id,quantity,price_adjustment_cents,is_required").eq("bundle_id",bundle.id).eq("business_id",business.id).order("sort_order"),
      ]);
      try{resolvedBundle=resolveRentalBundle({bundle,groups:(groups??[]).map((group:any)=>({...group,items:group.rental_bundle_group_items??[]})),addons:addons??[],selectedGroupItems:body.bundleSelections?.groupItems??{},selectedAddonItems:body.bundleSelections?.addonItems??[],rentalDate:body.rentalDate!});}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Choose valid bundle items."},{status:400});}
      requestedItems.splice(0,requestedItems.length,...resolvedBundle.items);
      bundleSnapshot={id:bundle.id,name:bundle.name,slug:bundle.slug,description:bundle.description,weekdayPriceCents:bundle.weekday_price_cents,weekendPriceCents:bundle.weekend_price_cents,allowPromotionalDiscounts:bundle.allow_promotional_discounts};
      if((body.options?.length??0)>0||(body.operators?.length??0)>0||Number(body.additionalHours??0)>0||body.overnight===true)return NextResponse.json({error:"Bundle pricing cannot be changed with standalone options."},{status:400});
    }
    const {data:cancellationPolicy,error:policyLoadError}=business?await supabase.from("business_website_settings").select("cancellation_policy_enabled,cancellation_policy_text,require_cancellation_acknowledgment,weather_policy_text,rental_waiver_policy_text,custom_domain,domain_status,status").eq("business_id",business.id).maybeSingle():{data:null,error:null};
    if(policyLoadError)return NextResponse.json({error:"The cancellation policy could not be verified. Please try again."},{status:503});
    const policyError=quoteOnly?null:cancellationPolicyError(cancellationPolicy,body.cancellationPolicyAccepted,body.cancellationPolicyText);
    if(policyError)return NextResponse.json({error:policyError},{status:400});
    const weatherPolicy=cancellationPolicy?.weather_policy_text??DEFAULT_WEATHER_POLICY,waiverPolicy=cancellationPolicy?.rental_waiver_policy_text??DEFAULT_RENTAL_WAIVER_POLICY;
    if(body.weatherPolicyText!==weatherPolicy||body.rentalWaiverPolicyText!==waiverPolicy)return NextResponse.json({error:"The rental policies changed. Refresh checkout and review them before continuing."},{status:400});
    const policyAcknowledged=Boolean(cancellationPolicy?.cancellation_policy_enabled&&(body.cancellationPolicyAccepted===true||body.cancellationPolicyAccepted==="true"));
    timing.mark("tenant_and_policy");
    let deliveryQuote:DeliveryQuote|null=null;
    let deliveryPricingDisabled=false;
    if(business){
      const {data:deliveryConfig,error:deliveryConfigError}=await supabase.from("delivery_fee_settings").select("enabled").eq("business_id",business.id).maybeSingle();
      deliveryPricingDisabled=deliveryConfig?.enabled===false;
      if(deliveryConfigError)return NextResponse.json({error:"Delivery settings could not be verified. Please try again."},{status:503});
      if(deliveryConfig?.enabled){
        if(!process.env.GOOGLE_MAPS_API_KEY)return NextResponse.json({error:"Delivery address verification is temporarily unavailable. Please try again shortly."},{status:503,headers:{"cache-control":"no-store"}});
        if(!verifiedDestination)return NextResponse.json({error:"Choose a verified delivery address so we can calculate delivery before payment."},{status:400});
        try{deliveryQuote=await timing.measure("delivery",()=>(quoteOnly?quoteBusinessDeliveryReadOnly:quoteBusinessDelivery)(supabase,business.id,verifiedDestination!));}catch(error){console.error("Checkout delivery calculation failed",{businessId:business.id,operation:"authoritative_delivery_quote",errorCode:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:deliveryQuoteMessage(error),code:"delivery_quote_unavailable"},{status:503});}
        if(deliveryQuote&&!deliveryQuote.eligible)return NextResponse.json({error:deliveryQuote.requiresQuote?"This address is outside our normal service area. Send us a request and we'll let you know if we can accommodate it.":"This address is outside the area available for online booking.",code:deliveryQuote.requiresQuote?"delivery_quote_required":"outside_service_area",delivery:deliveryQuote},{status:422});
      }
    }
    if(business&&publicBooking){
      const weekday=new Date(`${body.rentalDate}T12:00:00Z`).getUTCDay();
      const {data:availableHours,error:hoursError}=await supabase.from("booking_availability").select("start_time,end_time").eq("business_id",business.id).eq("weekday",weekday).eq("active",true);
      if(hoursError)return NextResponse.json({error:"Business hours could not be verified. Please try again."},{status:500});
      if(!(availableHours??[]).some(row=>body.startTime!>=String(row.start_time).slice(0,5)&&body.startTime!<=String(row.end_time).slice(0,5)))return NextResponse.json({error:"Choose a rental start time within the business’s available hours."},{status:409});
      const timezone=publicBooking.timezone??"America/Phoenix";
      const requestedStartsAt=zonedDateTimeToUtc(body.rentalDate!,body.startTime!,timezone),requestedEndsAt=zonedDateTimeToUtc(body.rentalEndDate!,body.endTime!,timezone);
      if(requestedEndsAt<=requestedStartsAt)return NextResponse.json({error:"We couldn't calculate the rental period from that arrival time. Choose the arrival time again."},{status:400});
      const {data:blackout,error:blackoutError}=await supabase.from("booking_blackouts").select("id").eq("business_id",business.id)
        .lt("starts_at",requestedEndsAt.toISOString()).gt("ends_at",requestedStartsAt.toISOString()).limit(1);
      if(blackoutError)return NextResponse.json({error:"The selected time could not be verified. Please try again."},{status:500});
      if(blackout?.length)return NextResponse.json({error:"That date or time is blocked by the business. Please choose another time."},{status:409});
    }
    timing.mark("delivery_and_schedule");
    const {data:paymentAccount,error:paymentAccountError}=business?await supabase.from("business_payment_accounts")
      .select("provider_account_id,onboarding_status,charges_enabled,payouts_enabled")
      .eq("business_id",business.id).eq("provider","stripe").maybeSingle():{data:null};
    const configuredDepositPercent=business?Number(publicBooking?.rental_deposit_percent??25):25;
    const paymentPolicy=rentalPublicPaymentPolicy({
      depositPercent:configuredDepositPercent,
      stripeSecretConfigured:Boolean(stripeKey),
      paymentAccount:paymentAccount?.provider_account_id?paymentAccount:null,
    });
    const depositPercent=paymentPolicy.depositPercent;
    if(paymentPolicy.requiresOnlineDeposit&&(paymentAccountError||!paymentPolicy.onlinePaymentsReady)){
      return NextResponse.json({error:"Online payment is temporarily unavailable for this rental business. Please contact the business to complete your reservation."},{status:503});
    }
    const onlinePaymentsReady=paymentPolicy.onlinePaymentsReady;

    const ids = requestedItems.map((item) => item.inventoryItemId);
    const { data: items, error: itemError } = await supabase
      .from("inventory_items")
      .select("business_id,id,name,daily_price_cents,is_taxable,tax_code,category,category_id,rental_inventory_categories(tax_code,name),active,allow_quantity,stock_quantity,power_outlets_required,power_instructions,standard_rental_hours_override,allow_multi_day_override,additional_day_pricing_type_override,additional_day_discount_percent_override,additional_day_flat_rate_cents_override,max_rental_days_override,operator_mode,operator_hourly_rate_cents,operator_default_selected,allow_extended_rental_override,additional_hour_price_cents_override,overnight_available_override,overnight_price_cents_override")
      .in("id", ids)
      .match(business?{business_id:business.id}:{})
      .eq("active", true);
    if (itemError || !items || items.length !== ids.length) return NextResponse.json({ error: "One or more selected rental items are no longer available." }, { status: 404 });

    if(items.some(item=>item.business_id&&item.business_id!==business?.id))return NextResponse.json({error:"Open this business’s booking page to reserve these rentals."},{status:400});

    const requestedCustomerAddons=Array.isArray(body.customerCatalogAddons)?body.customerCatalogAddons:[];
    let requestedThemedBanners=Array.isArray(body.themedBannerSelections)?body.themedBannerSelections:[];
    if(typeof body.themedBannerSelections==="string"){try{const parsed=JSON.parse(body.themedBannerSelections);requestedThemedBanners=Array.isArray(parsed)?parsed:[];}catch{return NextResponse.json({error:"One or more themed banner selections are invalid."},{status:400});}}
    if(requestedThemedBanners.length>50)return NextResponse.json({error:"Too many themed banners were selected."},{status:400});
    const themedBannerByInventory=new Map<string,string>();
    for(const selection of requestedThemedBanners){
      if(!hasText(selection.bannerId)||!hasText(selection.inventoryItemId)||!/^[-0-9a-f]{36}$/i.test(selection.bannerId)||!/^[-0-9a-f]{36}$/i.test(selection.inventoryItemId)||themedBannerByInventory.has(selection.inventoryItemId))return NextResponse.json({error:"One or more themed banner selections are invalid."},{status:400});
      themedBannerByInventory.set(selection.inventoryItemId,selection.bannerId);
    }
    if([...themedBannerByInventory.keys()].some(id=>!requestedItems.some(item=>item.inventoryItemId===id)))return NextResponse.json({error:"A themed banner must be assigned to a selected rental."},{status:400});
    if(requestedCustomerAddons.length>20)return NextResponse.json({error:"Too many add-ons were selected."},{status:400});
    const customerAddonQuantities=new Map<string,number>();
    for(const requested of requestedCustomerAddons){
      if(!hasText(requested.catalogId)||!Number.isInteger(requested.quantity)||Number(requested.quantity)<1)return NextResponse.json({error:"One or more selected add-ons are invalid."},{status:400});
      const catalogId=requested.catalogId.trim();
      if(customerAddonQuantities.has(catalogId))return NextResponse.json({error:"The same add-on cannot be selected more than once."},{status:400});
      customerAddonQuantities.set(catalogId,Number(requested.quantity));
    }
    if(body.powerNeed==="generator_request"){
      const {data:generators,error:generatorError}=await supabase.from("job_addon_catalog").select("id").eq("business_id",business.id).eq("is_power_generator",true).eq("is_active",true).eq("customer_visible",true).eq("visibility","public_future");
      if(generatorError||!generators?.length)return NextResponse.json({error:"A priced generator is not available for this booking. Please choose another power option."},{status:409});
      const requestedGenerators=generators.filter(generator=>customerAddonQuantities.has(generator.id));
      if(requestedGenerators.length>1||(!requestedGenerators.length&&generators.length!==1))return NextResponse.json({error:"Choose one available generator."},{status:409});
      // Older clients send only the power answer. Preserve the selected quantity
      // when the current client supplies the catalog selection.
      if(!requestedGenerators.length)customerAddonQuantities.set(generators[0].id,1);
    }
    type EligibleCatalogAddon={id:string;name:string;tax_code?:string|null;is_power_generator?:boolean;default_unit_price_cents:number;is_taxable:boolean;max_customer_quantity:number};
    let electrical=await loadElectricalSnapshot(supabase,business.id,requestedItems,["electricity","unsure","generator_request"].includes(String(body.powerNeed))?body.powerNeed!:null);
    const eligibleCatalogAddons:EligibleCatalogAddon[]=customerAddonQuantities.size?await eligibleCustomerAddons(supabase,{businessId:business.id,powerState:electrical.state,allowGenerator:true,generatorQuantities:Object.fromEntries(customerAddonQuantities),equipment:requestedItems,endDate:body.rentalEndDate,rentalItemIds:requestedItems.map(item=>item.inventoryItemId),date:body.rentalDate!,startTime:body.startTime!,endTime:body.endTime!}) as EligibleCatalogAddon[]:[];
    const eligibleCatalogAddonById=new Map<string,EligibleCatalogAddon>(eligibleCatalogAddons.map(addon=>[addon.id,addon]));
    const selectedCatalogAddons=[...customerAddonQuantities].map(([catalogId,quantity])=>({catalogId,quantity,addon:eligibleCatalogAddonById.get(catalogId)}));
    if(selectedCatalogAddons.some(selection=>!selection.addon||quantityExceeds(selection.quantity,selection.addon.max_customer_quantity)))return NextResponse.json({error:"One or more selected add-ons are no longer available. Review your booking and try again."},{status:409});
    const chosenGenerator=selectedCatalogAddons.find(selection=>selection.addon?.is_power_generator);
    if(chosenGenerator){
      if(selectedCatalogAddons.filter(s=>s.addon?.is_power_generator).length!==1)
       return NextResponse.json({error:"Choose one available generator."},{status:400});
      electrical=await loadElectricalSnapshot(supabase,business.id,requestedItems,["electricity","unsure","generator_request"].includes(String(body.powerNeed))?body.powerNeed!:null,{id:chosenGenerator.catalogId,quantity:chosenGenerator.quantity});
    }
    const bannerMatches=requestedThemedBanners.length?await loadBannerMatches(supabase,business.id,requestedItems.map(item=>item.inventoryItemId),body.rentalDate!):[];
    const selectedThemedBanners=requestedThemedBanners.map(selection=>{
      const match=bannerMatches.find(b=>b.id===selection.bannerId&&b.inventoryItemId===selection.inventoryItemId);
      return {...selection,banner:match?{compatible_inventory_item_id:match.inventoryItemId,name:match.name,tax_code:match.taxCode,default_unit_price_cents:match.unitPriceCents,is_taxable:match.isTaxable}:undefined};
    });
    if(selectedThemedBanners.some(selection=>!selection.banner||selection.banner.compatible_inventory_item_id!==selection.inventoryItemId))return NextResponse.json({error:"One or more themed banners are no longer compatible with the selected rentals."},{status:409});
    if(bannerMatches.some(banner=>themedBannerByInventory.get(banner.inventoryItemId)===banner.id&&customerAddonQuantities.has(banner.catalogId)))return NextResponse.json({error:"A banner can only be selected once through the compatible themed banner picker."},{status:400});

    const {data:configuredOptions,error:optionsError}=await supabase.from("inventory_item_booking_options").select("id,inventory_item_id,name,required,inventory_item_booking_option_choices(id,label,price_adjustment_cents)").eq("business_id",business!.id).in("inventory_item_id",ids);
    if(optionsError)return NextResponse.json({error:"Booking options could not be verified. Please try again."},{status:503});
    const submittedOptions=Array.isArray(body.options)?body.options:[];
    const selectionsByItem=new Map<string,{optionId:string;choiceId:string}[]>();
    for(const selection of submittedOptions){if(!hasText(selection.inventoryItemId)||!hasText(selection.optionId)||!hasText(selection.choiceId))return NextResponse.json({error:"Choose a valid booking option."},{status:400});(selectionsByItem.get(selection.inventoryItemId)??selectionsByItem.set(selection.inventoryItemId,[]).get(selection.inventoryItemId)!).push({optionId:selection.optionId,choiceId:selection.choiceId});}
    const optionSnapshotsByItem=new Map<string,{option_id:string;option_name:string;choice_id:string;choice_label:string;price_adjustment_cents:number}[]>();
    for(const option of configuredOptions??[]){const selected=(selectionsByItem.get(option.inventory_item_id)??[]).filter(value=>value.optionId===option.id);if(option.required&&selected.length!==1)return NextResponse.json({error:`Choose ${option.name}.`},{status:400});if(selected.length>1)return NextResponse.json({error:`Choose only one ${option.name}.`},{status:400});if(selected.length){const choice=(option.inventory_item_booking_option_choices??[]).find((value:any)=>value.id===selected[0].choiceId);if(!choice)return NextResponse.json({error:`Choose a valid ${option.name}.`},{status:400});(optionSnapshotsByItem.get(option.inventory_item_id)??optionSnapshotsByItem.set(option.inventory_item_id,[]).get(option.inventory_item_id)!).push({option_id:option.id,option_name:option.name,choice_id:choice.id,choice_label:choice.label,price_adjustment_cents:Number(choice.price_adjustment_cents)});}}
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const orderedItems = requestedItems.map((requested) => ({ ...itemsById.get(requested.inventoryItemId)!, quantity: requested.quantity }));
    for (const item of orderedItems) {
      if (!item.allow_quantity && item.quantity !== 1) return NextResponse.json({ error: `${item.name} can only be added once.` }, { status: 400 });
      if (item.quantity > item.stock_quantity) return NextResponse.json({ error: `Only ${item.stock_quantity} of ${item.name} are in inventory.` }, { status: 400 });
    }
    const startInstant=zonedDateTimeToUtc(body.rentalDate!,body.startTime!,publicBooking?.timezone??"America/Phoenix"),endInstant=zonedDateTimeToUtc(body.rentalEndDate!,body.endTime!,publicBooking?.timezone??"America/Phoenix");
    const durationBusinessRules={standardRentalHours:Number(publicBooking?.standard_rental_hours??24),allowExtendedRental:Boolean(publicBooking?.allow_extended_rental),additionalHourPriceCents:Number(publicBooking?.additional_hour_price_cents??0),overnightAvailable:Boolean(publicBooking?.overnight_available),overnightPriceCents:Number(publicBooking?.overnight_price_cents??0)};
    const requestedAdditionalHours=Math.max(0,Math.min(168,Math.floor(Number(body.additionalHours??0))));
    const requestedOvernight=body.overnight===true;
    const businessRules={standardRentalHours:Number(publicBooking?.standard_rental_hours??24),allowMultiDay:Boolean(publicBooking?.allow_multi_day_rentals),additionalDayPricingType:(publicBooking?.additional_day_pricing_type??"full_price") as "full_price"|"percentage_discount"|"flat_rate",additionalDayDiscountPercent:Number(publicBooking?.additional_day_discount_percent??0),additionalDayFlatRateCents:publicBooking?.additional_day_flat_rate_cents==null?null:Number(publicBooking.additional_day_flat_rate_cents),maxRentalDays:publicBooking?.max_rental_days==null?null:Number(publicBooking.max_rental_days)};
    const requestedOperators=new Map((Array.isArray(body.operators)?body.operators:[]).filter(row=>hasText(row.inventoryItemId)).map(row=>[row.inventoryItemId!.trim(),row.selected===true]));
    let pricedItems;try{for(const item of orderedItems)assertPublicRentalPeriod({offer:body.offer,businessId:business!.id,rentalDate:body.rentalDate!,rentalEndDate:body.rentalEndDate!,item});const rentalDays=calculateRentalCalendarDays(body.rentalDate!,body.rentalEndDate!);pricedItems=await Promise.all(orderedItems.map(async item=>{const rules=resolveRentalPricingRules(businessRules,item),offer=rentalOfferPricingContext({offer:body.offer,businessId:business!.id,rentalDate:body.rentalDate!,rentalEndDate:body.rentalEndDate!,item}),price=applyRentalOfferPrice(await resolveRentalDatePrice(supabase,{businessId:business!.id,rentalItemId:item.id,rentalDate:offer?.pricingDate??body.rentalDate!,timeZone:publicBooking?.timezone??"America/Phoenix"}),rentalDays,rules,offer),operator=operatorCharge(item,startInstant,endInstant,item.quantity,requestedOperators.get(item.id));const duration= rentalDurationAdjustment(resolveRentalDurationRules(durationBusinessRules,item),requestedAdditionalHours,requestedOvernight),optionSelections=optionSnapshotsByItem.get(item.id)??[],optionAdjustmentCents=optionSelections.reduce((sum,selection)=>sum+selection.price_adjustment_cents,0);return {...item,...price,operator,...duration,optionSelections,optionAdjustmentCents};}));}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"The rental period is invalid."},{status:400});}
    const authoritativeItems=pricedItems.map(item=>({id:item.id,quantity:item.quantity,rentalUnitPriceCents:item.totalUnitPriceCents,unitPriceCents:item.totalUnitPriceCents+(item.operator.chargeCents/item.quantity)}));
    if(resolvedBundle&&hasText(body.promoCode)&&!resolvedBundle.allowPromotions)return NextResponse.json({error:"Promo codes do not apply to this bundle."},{status:400});
    const promoItems=resolvedBundle?[{id:body.bundleId!.trim(),quantity:1,rentalUnitPriceCents:resolvedBundle.rentalSubtotalCents,unitPriceCents:resolvedBundle.rentalSubtotalCents}]:authoritativeItems;
    const promo=hasText(body.promoCode)&&business?await validateRentalPromo(supabase,{businessId:business.id,code:body.promoCode,email:body.email,items:promoItems,deliveryFeeCents:deliveryQuote?.feeCents??0}):null;
    if(promo&&!promo.ok)return NextResponse.json({error:promo.error},{status:400});

    const notifyCheckoutTaxFailure=async(error:unknown)=>notifyCheckoutTaxReview({businessId:business.id,businessSlug:business.slug,kind:"failure",error});
    const [{data:billing,error:billingError},{data:taxCustomer,error:customerTaxError},{data:deliverySettings,error:deliverySettingsError}]=await Promise.all([
      supabase.from("business_billing_settings").select("tax_enabled,tax_calculation_method,tax_display_mode,default_tax_rate_basis_points,default_invoice_item_taxable,default_stripe_tax_code,default_addon_stripe_tax_code,default_service_stripe_tax_code,default_delivery_stripe_tax_code").eq("business_id",business.id).maybeSingle(),
      supabase.from("customers").select("id,tax_exempt").eq("business_id",business.id).eq("is_deleted",false).ilike("email",body.email!.trim().replace(/[\\%_]/g,character=>"\\"+character)).maybeSingle(),
      supabase.from("delivery_fee_settings").select("delivery_taxable").eq("business_id",business.id).maybeSingle(),
    ]);
    if(billingError||customerTaxError||deliverySettingsError){await notifyCheckoutTaxFailure(billingError??customerTaxError??deliverySettingsError);return NextResponse.json({error:"We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business to complete your booking."},{status:503});}
    const taxSettings:BusinessTaxSettings={taxEnabled:Boolean(billing?.tax_enabled),calculationMethod:billing?.tax_calculation_method==="automatic"?"automatic":"manual",displayMode:billing?.tax_display_mode==="inclusive"?"inclusive":"exclusive",manualTaxRateBasisPoints:Number(billing?.default_tax_rate_basis_points??0),defaultInvoiceItemTaxable:billing?.default_invoice_item_taxable??true};
    const operatorTotalCents=pricedItems.reduce((sum,item)=>sum+item.operator.chargeCents,0);
    const bundleLineAllocations=resolvedBundle?allocateBundleRevenue(pricedItems.map(item=>({inventoryItemId:item.id,quantity:item.quantity,listUnitPriceCents:item.totalUnitPriceCents})),resolvedBundle.rentalSubtotalCents):null;
    const allocationByItem=new Map(bundleLineAllocations?.map(line=>[line.inventoryItemId,line.lineTotalCents]));
    const rentalTaxLines=pricedItems.map(item=>{const resolved=resolveRentalStripeTaxCode({itemTaxCode:item.tax_code,categoryTaxCode:(item.rental_inventory_categories as {tax_code?:string|null}|null)?.tax_code,businessDefaultTaxCode:billing?.default_stripe_tax_code});return {id:item.id,amountCents:allocationByItem.get(item.id)??(item.totalUnitPriceCents+item.optionAdjustmentCents+item.durationAdjustmentCents)*item.quantity+item.operator.chargeCents,taxable:item.is_taxable??taxSettings.defaultInvoiceItemTaxable,taxCode:resolved.taxCode,taxCodeSource:resolved.source,discountEligible:!promo?.ok||promo.snapshot.appliesTo==="order"||promo.eligibleItemIds?.has(resolvedBundle?body.bundleId!.trim():item.id)!==false};});
    const automaticTax=taxSettings.taxEnabled&&taxSettings.calculationMethod==="automatic"&&!taxCustomer?.tax_exempt;
    let customerAddonTaxLines,themedBannerTaxLines,deliveryClassification;
    try{
      deliveryClassification=resolveStripeTaxClassification({component:"Delivery",taxable:deliverySettings?.delivery_taxable??false,defaultTaxable:taxSettings.defaultInvoiceItemTaxable,deliveryDefaultTaxCode:billing?.default_delivery_stripe_tax_code,automaticTax:false});
      customerAddonTaxLines=selectedCatalogAddons.map(selection=>{const classification=resolveCatalogAddonTaxClassification({name:selection.addon!.name,taxable:Boolean(selection.addon!.is_taxable),taxCode:selection.addon!.tax_code,defaultAddonTaxCode:billing?.default_addon_stripe_tax_code,automaticTax});return {id:`customer_addon:${selection.catalogId}`,amountCents:selection.quantity*Number(selection.addon!.default_unit_price_cents),...classification,discountEligible:false};});
      themedBannerTaxLines=selectedThemedBanners.map(selection=>{const classification=resolveCatalogAddonTaxClassification({name:selection.banner!.name,taxable:Boolean(selection.banner!.is_taxable),taxCode:selection.banner!.tax_code,defaultAddonTaxCode:billing?.default_addon_stripe_tax_code,automaticTax});return {id:`themed_banner:${selection.bannerId}:${selection.inventoryItemId}`,amountCents:Number(selection.banner!.default_unit_price_cents),...classification,discountEligible:false};});
    }catch(error){if(error instanceof TaxClassificationConfigurationError){await notifyCheckoutTaxFailure(error);return NextResponse.json({error:"We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business to complete your booking."},{status:503});}throw error;}
    const taxLines:BookingTaxLine[]=[...rentalTaxLines,...customerAddonTaxLines,...themedBannerTaxLines];
    const setupSelected=body.setupSelected===true||body.setupSelected==="true"||(typeof body.setupProductIds==="string"&&body.setupProductIds!=="[]")||(Array.isArray(body.setupProductIds)&&body.setupProductIds.length>0);
    const setupResponded=setupSelected||body.setupSelected===false||body.setupSelected==="false";
    const {data:setupSettings,error:setupError}=setupResponded&&process.env.SETUP_SERVICE_CHECKOUT_ENABLED==="true"
      ?await supabase.from("rental_setup_service_settings").select("*").eq("business_id",business.id).maybeSingle()
      :{data:null,error:null};
    if(setupError){await notifyCheckoutTaxFailure(setupError);return NextResponse.json({error:"We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business to complete your booking."},{status:503});}
    const perProductSetup=setupServicePerProductSelectionEnabledForBusiness(business.id);
    const setupProductIds=typeof body.setupProductIds==="string"?JSON.parse(body.setupProductIds):body.setupProductIds;
    if(setupProductIds!==undefined&&(!perProductSetup||!Array.isArray(setupProductIds)||setupProductIds.some(id=>typeof id!=="string")))return NextResponse.json({error:"Per-product setup selection is unavailable."},{status:403});
    const setupItems=setupProductIds===undefined?orderedItems:orderedItems.filter(item=>setupProductIds.includes(item.id));
    const setupQuantities=groupSetupQuantities(setupItems.map(item=>({
      id:item.id,category:String(item.category??(item.rental_inventory_categories as {name?:string}|null)?.name??""),quantity:item.quantity,
    })),setupSettings?.product_overrides);
    const setupRule=setupSettings?{enabled:Boolean(setupSettings.enabled),name:String(setupSettings.service_name),description:setupSettings.service_description??null,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:(setupSettings.prices_by_category??{}) as Record<string,number>,productOverrides:(setupSettings.product_overrides??{}) as Record<string,number|null>}:undefined;
    const setupFee=calculateSetupServiceFee(setupRule,setupQuantities);
    if(setupSelected&&!setupFee.eligible)return NextResponse.json({error:"Setup and teardown is not available for the selected rentals."},{status:409});
    if(setupSelected&&setupFee.eligible){
      let setupClassification;
      try{setupClassification=resolveStripeTaxClassification({component:"Setup and teardown",taxable:setupSettings?.taxable,defaultTaxable:taxSettings.defaultInvoiceItemTaxable,serviceTaxCode:setupSettings?.tax_code,serviceDefaultTaxCode:billing?.default_service_stripe_tax_code,automaticTax,requireServiceCode:true});}
      catch(error){if(error instanceof TaxClassificationConfigurationError){await notifyCheckoutTaxFailure(error);return NextResponse.json({error:"We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business to complete your booking."},{status:503});}throw error;}
      const setupProductLines=setupItems.map(item=>{const override=setupRule?.productOverrides?.[item.id];const category=String(item.category??(item.rental_inventory_categories as {name?:string}|null)?.name??"");const rate=Object.hasOwn(setupRule?.productOverrides??{},item.id)?override:(setupRule?.pricesByCategory as Record<string,number>)[category];return {id:`${RENTAL_SETUP_SERVICE_ID}:product:${item.id}`,amountCents:item.quantity*Number(rate??0),taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true};}).filter(line=>line.amountCents>=0);
      const rawSetup=setupProductLines.reduce((sum,line)=>sum+line.amountCents,0),minimumAdjustment=Math.max(0,setupFee.feeCents-rawSetup);
      taxLines.push(...setupProductLines);if(minimumAdjustment>0)taxLines.push({id:`${RENTAL_SETUP_SERVICE_ID}:minimum`,amountCents:minimumAdjustment,taxable:setupClassification.taxable,taxCode:setupClassification.taxCode,discountEligible:true});
    }
    const {data:deliveryRuleRows,error:deliveryRuleError}=await supabase.from("rental_delivery_rules").select("*").eq("business_id",business.id).eq("active",true).order("updated_at",{ascending:false});
    if(deliveryRuleError)return NextResponse.json({error:"Rental delivery rules could not be verified."},{status:503});
    let deliveryRule;
    try{deliveryRule=rentalDeliveryRuleFromRows((Array.isArray(deliveryRuleRows)?deliveryRuleRows:deliveryRuleRows?[deliveryRuleRows]:[]) as any[]);}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Rental delivery rules are ambiguous."},{status:503});}
    const classification=classifyRentalDelivery(orderedItems.map(item=>({kind:"rental",category:(item.rental_inventory_categories as {name?:string}|null)?.name??item.category,quantity:item.quantity})));
    const deliveryResolution=resolveRentalDeliveryPricing(deliveryRule,{
      classification,rentalSubtotalCents:pricedItems.reduce((sum,item)=>sum+(item.totalUnitPriceCents+item.optionAdjustmentCents+item.durationAdjustmentCents)*item.quantity+item.operator.chargeCents,0),
      pickup:false,base:deliveryQuote,explicitlyDisabled:deliveryPricingDisabled,
    });
    if(!deliveryResolution.eligible)return NextResponse.json({error:deliveryResolution.message,
      code:deliveryResolution.code==="minimum"?"rental_delivery_minimum":"delivery_quote_unavailable"},{status:deliveryResolution.code==="unavailable"?503:422});
    const deliveryFeeOverride=deliveryResolution.feeCents;
    timing.mark("inventory_pricing_promo_setup");
    let taxCalculation;
    try{
      taxCalculation=await timing.measure("financial_tax",()=>calculateBookingTax({
        lines:taxLines,
        discountCents:promo?.ok?promo.discountCents:0,
        discountIncludesDelivery:promo?.ok&&promo.snapshot.appliesTo==="order",
        delivery:{id:"delivery",amountCents:deliveryFeeOverride,taxable:deliveryClassification.taxable,taxCode:deliveryClassification.taxCode},
        settings:taxSettings,exempt:Boolean(taxCustomer?.tax_exempt),depositPercent:onlinePaymentsReady?depositPercent:0,
      },async lines=>{
        const enteredAddress=verifiedDestination?null:await timing.measure("tax_address",()=>resolveGoogleAddress({line1:body.address!,city:body.city!,region:"",postalCode:body.zipCode!,countryCode:"US"}));
        const normalized=enteredAddress?.status==="verified"?enteredAddress.normalizedAddress:null;
        const address={line1:verifiedDestination?.streetAddress??normalized?.line1??"",city:verifiedDestination?.city??normalized?.city??"",state:verifiedDestination?.state??normalized?.region??"",postal_code:verifiedDestination?.postalCode??normalized?.postalCode??"",country:verifiedDestination?.country??normalized?.countryCode??""};
        return bookingTaxProvider(paymentAccount?.provider_account_id,address,taxSettings.displayMode,undefined,timing)(lines);
      }));
    }catch(error){
      if((error as {code?:unknown})?.code==="stripe_tax_inactive"){
        await logInactiveBookingTaxSettings(business.id,paymentAccount?.provider_account_id);
      }
      // Keep the customer-facing message safe, but retain the provider reason so
      // address/registration/account failures are diagnosable in Vercel logs.
      console.error("Checkout automatic tax calculation failed",{
        businessId:business.id,
        operation:"automatic_booking_tax",
        accountId:paymentAccount?.provider_account_id??null,
        address:{city:body.city,state:verifiedDestination?.state??null,postalCode:body.zipCode,country:verifiedDestination?.country??"US"},
        errorCode:(error as {code?:unknown})?.code??null,
        errorType:(error as {type?:unknown})?.type??null,
        errorMessage:error instanceof Error?error.message:String(error),
      });
      await notifyCheckoutTaxFailure(error);
      const customerMessage="We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business to complete your booking.";
      return NextResponse.json({error:error instanceof TaxClassificationConfigurationError?customerMessage:"We couldn’t confirm the total for this booking. No booking or payment was created. Please contact the business or try again later."},{status:503});
    }
    const providerMetadata=taxCalculation.snapshot.providerMetadata as {classificationWarnings?:Array<{reference:string;taxCode:string;reason:string}>}|null;
    if(providerMetadata?.classificationWarnings?.length){
      const notification=await notifyCheckoutTaxReview({businessId:business.id,businessSlug:business.slug,kind:"exemption",warnings:providerMetadata.classificationWarnings});
      if(notification.status==="failed")return NextResponse.json({error:"We couldn’t verify sales tax for this selection. No booking or payment was created. Please contact the business."},{status:503});
    }
    if(deliveryRule){
      const rentalIds=new Set(rentalTaxLines.map(line=>line.id));
      const discountedRentalSubtotal=taxCalculation.snapshot.lines.reduce((sum,line)=>sum+(rentalIds.has(line.id)?line.amountCents:0),0);
      const ruleResult=resolveRentalDeliveryPricing(deliveryRule,{classification,rentalSubtotalCents:discountedRentalSubtotal,pickup:false,base:deliveryQuote,explicitlyDisabled:deliveryPricingDisabled});
      if(!ruleResult.eligible)return NextResponse.json({error:ruleResult.message,code:"rental_delivery_minimum"},{status:422});
    }
    if(taxSettings.taxEnabled&&taxSettings.calculationMethod==="automatic"&&!taxCustomer?.tax_exempt)console.info("Checkout Stripe Tax line diagnostics",{businessId:business.id,operation:"automatic_booking_tax",accountId:paymentAccount?.provider_account_id??null,lines:bookingTaxLineDiagnostics({items:pricedItems,lines:rentalTaxLines.filter(line=>line.taxable&&line.amountCents>0),snapshots:taxCalculation.snapshot.lines})});
    const {subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents}=taxCalculation;
    let depositCents=taxCalculation.depositCents;
    let remainingBalanceCents=taxCalculation.remainingBalanceCents;
    if(!quoteOnly&&!cancellationPolicy?.cancellation_policy_enabled&&onlinePaymentsReady&&depositCents>0&&body.depositAccepted!=="true"&&body.depositAccepted!==true)return NextResponse.json({error:"Please acknowledge the non-refundable deposit policy."},{status:400});
    if(!quoteOnly&&onlinePaymentsReady&&depositCents>0&&depositCents<totalCents&&body.finalPaymentAccepted!=="true"&&body.finalPaymentAccepted!==true)return NextResponse.json({error:"Please authorize the remaining balance to be charged after the job is completed."},{status:400});
    const deliveryTaxLine=taxCalculation.snapshot.lines.find(line=>line.id==="delivery")!;
    const deliveryRuleSnapshot={...(deliveryQuote?.snapshot.rule??{}),rentalPricingSource:deliveryResolution.source,zoneUpperMiles:deliveryResolution.zoneUpperMiles,effectiveFeeCents:deliveryFeeOverride,rentalRuleId:deliveryRule?.id??null,taxable:deliveryTaxLine.taxable,taxCents:deliveryTaxLine.taxCents,taxRateBasisPoints:taxSettings.calculationMethod==="manual"?(taxSettings.taxEnabled&&!taxCustomer?.tax_exempt&&deliveryTaxLine.taxable?taxSettings.manualTaxRateBasisPoints:0):null,taxCalculationId:taxCalculation.snapshot.calculationId};
    if(setupResponded&&setupRule&&setupFee.eligible){
      const selectedSetupProducts=setupItems.map(item=>{const override=setupRule.productOverrides?.[item.id];const category=String(item.category??(item.rental_inventory_categories as {name?:string}|null)?.name??"");const rate=Object.hasOwn(setupRule.productOverrides??{},item.id)?override:(setupRule.pricesByCategory as Record<string,number>)[category];return {inventoryItemId:item.id,category,quantity:item.quantity,unitRateCents:Number(rate??0),pricingSource:Object.hasOwn(setupRule.productOverrides??{},item.id)?"product_override" as const:"category" as const,overrideMode:override===0?"complimentary" as const:Object.hasOwn(setupRule.productOverrides??{},item.id)?"custom" as const:"inherited" as const};}).filter(item=>item.unitRateCents>=0);
      const setupQuote={contractVersion:2 as const,serviceId:"rental_setup_service" as const,selected:setupSelected,eligible:true,selectedProducts:selectedSetupProducts,eligibleEquipmentQuantities:Object.fromEntries(selectedSetupProducts.map(item=>[item.inventoryItemId,item.quantity])),rawServiceSubtotalCents:selectedSetupProducts.reduce((sum,item)=>sum+item.quantity*item.unitRateCents,0),minimumChargeAdjustmentCents:Math.max(0,setupFee.feeCents-selectedSetupProducts.reduce((sum,item)=>sum+item.quantity*item.unitRateCents,0)),feeCents:setupSelected?setupFee.feeCents:0,selectionFingerprint:"checkout-accepted"};
      const snapshot=attachSetupFinancialSnapshot({checkout:{totalCents:totalCents,depositCents,remainingBalanceCents,snapshot:taxCalculation.snapshot},setupRule,setupQuote,acceptedLines:taxCalculation.snapshot.lines});
      Object.assign(taxCalculation.snapshot,snapshot);
      if(setupServicePerProductSelectionEnabledForBusiness(business.id)&&setupSelected){
        const setupTaxCents=taxCalculation.snapshot.lines.filter(line=>line.id.startsWith(RENTAL_SETUP_SERVICE_ID+":")).reduce((sum,line)=>sum+line.taxCents,0);
        const setupPrincipalCents=setupFee.feeCents;
        const eligibleDepositBasis=Math.max(0,totalCents-taxCents-setupPrincipalCents+(taxSettings.displayMode==="inclusive"?setupTaxCents:0));
        const configuredPercent=Math.max(0,Math.min(100,Number(publicBooking?.rental_deposit_percent??0)));
        const paymentMode=rentalPaymentModeFromDepositPercent(configuredPercent);
        depositCents=paymentMode.kind==="full_payment"?totalCents:paymentMode.kind==="invoice_later"?0:Math.min(totalCents,Math.round(eligibleDepositBasis*paymentMode.percent/100));
        remainingBalanceCents=totalCents-depositCents;
      }
    }
    const quoteSecret=process.env.CHECKOUT_IDENTITY_SECRET||process.env.MIXED_CHECKOUT_IDENTITY_SECRET||process.env.STRIPE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"";
    const quoteTerms={
      businessId:business.id,account:paymentAccount?.provider_account_id??null,
      schedule:[body.rentalDate,body.rentalEndDate,body.startTime,body.endTime,body.offer,body.additionalHours??null,body.overnight??false],
      destination:[body.address,body.city,body.zipCode,verifiedDestination?.state??null,verifiedDestination?.country??null],email:body.email?.trim().toLowerCase(),
      bundle:[body.bundleId??null,body.bundleSelections??null],
      items:requestedItems,options:body.options??[],operators:body.operators??[],
      addons:body.customerCatalogAddons??[],banners:body.themedBannerSelections??[],
      setup:[setupSelected,body.setupProductIds??null],power:body.powerNeed??null,promo:body.promoCode??"",
      deliveryPolicy:[deliveryResolution.source,deliveryResolution.zoneUpperMiles],
      amounts:[subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents,depositCents,remainingBalanceCents],
      lines:taxCalculation.snapshot.lines.map(line=>[line.id,line.amountCents,line.taxCents,line.taxable,line.taxCode]),
      settings:taxSettings,paymentMode:rentalPaymentModeFromDepositPercent(depositPercent),
      policies:[cancellationPolicy?.cancellation_policy_text??null,weatherPolicy,waiverPolicy],
    };
    const quoteFingerprint=checkoutQuoteFingerprint(quoteTerms);
    const {destination:_destination,email:_email,...consentTerms}=quoteTerms;
    if(quoteOnly){
      const lines:OrderSummaryLine[]=resolvedBundle
        ?[{id:"package:"+body.bundleId,kind:"package",name:"Rental package",quantity:1,amountCents:rentalTaxLines.reduce((sum,line)=>sum+line.amountCents,0)}]
        :pricedItems.flatMap(item=>rentalOrderSummaryLines({id:item.id,name:item.name,quantity:item.quantity,
          baseUnitCents:item.baseUnitPriceCents,additionalDaysCents:(item.totalUnitPriceCents-item.baseUnitPriceCents)*item.quantity,
          optionsCents:(item.optionAdjustmentCents+item.durationAdjustmentCents)*item.quantity,operatorCents:item.operator.chargeCents,
          totalCents:rentalTaxLines.find(line=>line.id===item.id)!.amountCents}));
      for(const selection of selectedCatalogAddons)lines.push({id:"addon:"+selection.catalogId,
        kind:selection.addon!.is_power_generator?"generator":"accessory",name:selection.addon!.name,quantity:selection.quantity,
        amountCents:selection.quantity*Number(selection.addon!.default_unit_price_cents)});
      for(const selection of selectedThemedBanners)lines.push({id:"banner:"+selection.bannerId,kind:"banner",
        name:selection.banner!.name,quantity:1,amountCents:Number(selection.banner!.default_unit_price_cents)});
      if(setupSelected&&setupFee.feeCents>0)lines.push({id:"setup",kind:"setup",name:setupRule?.name??"Setup and teardown",quantity:1,amountCents:setupFee.feeCents});
      const orderSummary=checkoutOrderSummary(lines,subtotalCents,promo?.ok?promo.code:null,
        rentalPaymentModeFromDepositPercent(onlinePaymentsReady?depositPercent:0));
      if(Buffer.byteLength(quoteSecret)<32)return NextResponse.json({error:"Checkout pricing is temporarily unavailable."},{status:503});
      return NextResponse.json({...issueCheckoutQuoteToken(quoteSecret,quoteFingerprint),orderSummary,consentTermsKey:checkoutQuoteFingerprint(consentTerms),requiresPriceReview:true,customerAddonQuoted:selectedCatalogAddons.length>0||selectedThemedBanners.length>0,subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents,depositCents,remainingBalanceCents,setupFeeCents:setupSelected?setupFee.feeCents:0,displayMode:taxSettings.displayMode},{headers:{"Cache-Control":"no-store",...timing.headers()}});
    }
    // Never create a reservation or payment until the customer has reviewed the authoritative amount.
    if(body.acceptedTotalCents!==totalCents||body.acceptedDepositCents!==depositCents)return NextResponse.json({requiresPriceReview:true,customerAddonQuote:selectedCatalogAddons.length>0||selectedThemedBanners.length>0,subtotalCents,discountCents,deliveryFeeCents,taxCents,totalCents,depositCents,remainingBalanceCents,setupFeeCents:setupSelected?setupFee.feeCents:0,displayMode:taxSettings.displayMode});
    if(!verifyCheckoutQuoteToken(quoteSecret,quoteFingerprint,body.quoteToken))
      return NextResponse.json({error:"Pricing changed or expired. Please review the updated total and authorize again.",code:"CHECKOUT_QUOTE_CHANGED"},{status:409});
    const powerRequirement=rentalPowerRequirement(orderedItems,requestedItems);
    const powerSelection=(body.powerNeed==="electricity"||body.powerNeed==="generator_request"||body.powerNeed==="unsure")?body.powerNeed:null;
    const powerRequestNote=(powerRequirement.totalOutlets>0||powerRequirement.hasUnconfiguredItems)?(powerSelection==="generator_request"?"Power request: Generator requested. Capacity requires staff confirmation and is not charged automatically.":powerSelection==="unsure"?"Power follow-up required: customer is unsure whether electricity is available.":powerRequirement.hasUnconfiguredItems?"Power review required: one or more selected rental items have no configured outlet requirement.":`Power requirement: ${powerRequirement.totalOutlets} electrical outlet${powerRequirement.totalOutlets===1?"":"s"} required.`):"";
    const bookingNotes=[body.notes?.trim(),powerRequestNote,!verifiedDestination?"Address verification required — confirm delivery address and fee before fulfillment.":null].filter(Boolean).join("\n");
    const reservationDetails={
      p_items: requestedItems.map((item,index)=>pricedItems[index].christmasExtraDays!==null&&!resolvedBundle?{...item,rentalOffer:"christmas"}:item),
      p_rental_date: body.rentalDate,
      p_rental_end_date: body.rentalEndDate,
      p_first_name: body.firstName!.trim(),
      p_last_name: body.lastName!.trim(),
      p_email: body.email!.trim(),
      p_phone: body.phone!.trim(),
      p_event_start_time: body.startTime,
      p_event_end_time: body.endTime,
      p_delivery_address: body.address!.trim(),
      p_delivery_city: body.city,
      p_delivery_zip: body.zipCode!.trim(),
      p_notes: bookingNotes,
    };
    const addonPayload=selectedCatalogAddons.map(selection=>{const line=taxCalculation.snapshot.lines.find(item=>item.id===`customer_addon:${selection.catalogId}`);return {catalogId:selection.catalogId,quantity:selection.quantity,taxCents:line?.taxCents??0,taxRateBasisPoints:taxSettings.calculationMethod==="manual"&&line?.taxable?taxSettings.manualTaxRateBasisPoints:0};});
    const requestKey=hasText(body.customerAddonRequestKey)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.customerAddonRequestKey)?body.customerAddonRequestKey:null;
    const themedBannerRequestKey=hasText(body.themedBannerRequestKey)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.themedBannerRequestKey)?body.themedBannerRequestKey:null;
    const { data, error: bookingError } = resolvedBundle?await supabase.rpc(addonPayload.length?"create_bundle_booking_with_accessories":"create_bundle_booking",{
      p_business_id:business.id,p_bundle_id:body.bundleId!.trim(),p_items:requestedItems,p_line_allocations:bundleLineAllocations,
      p_details:{rentalDate:body.rentalDate,rentalEndDate:body.rentalEndDate,firstName:body.firstName!.trim(),lastName:body.lastName!.trim(),email:body.email!.trim(),phone:body.phone!.trim(),startTime:body.startTime,endTime:body.endTime,address:body.address!.trim(),city:body.city,zipCode:body.zipCode!.trim(),notes:bookingNotes},
      p_bundle_snapshot:bundleSnapshot,p_selection_snapshot:{groups:body.bundleSelections?.groupItems??{},addons:body.bundleSelections?.addonItems??[],items:requestedItems},p_weekday_price_cents:resolvedBundle.basePriceCents,p_upgrade_cents:resolvedBundle.upgradeCents,p_addon_cents:resolvedBundle.addonCents,p_rental_subtotal_cents:resolvedBundle.rentalSubtotalCents,
      ...(addonPayload.length?{p_accessories:{
       electrical:{state:electrical.state},
       lines:selectedCatalogAddons.map(s=>({kind:"addon",id:s.catalogId,quantity:s.quantity,unitPriceCents:s.addon!.default_unit_price_cents})),
       snapshot:{lines:addonPayload.map(a=>({id:`addon:${a.catalogId}`,taxCents:a.taxCents}))}
      }}:{}),
    }):addonPayload.length?await supabase.rpc("create_public_booking_with_customer_addons",{...reservationDetails,p_customer_addons:addonPayload,p_addon_tax_rate_basis_points:0,p_request_key:requestKey}):await supabase.rpc("create_public_booking_quantities_timed",reservationDetails);
    if (bookingError) {
      const message = bookingError.message || "Could not create the reservation.";
      const sharedInventoryConflict=/same equipment/i.test(message),conflict=bookingError.code==="23505"||/one_active_(?:reservation|booking)_per_item_date|same equipment|already reserved/i.test(message);
      const deliveryCityConstraint=/bookings_delivery_city_check|delivery is currently available only/i.test(message);
      const customerMessage=sharedInventoryConflict?"These rentals use some of the same equipment. Please choose either the combo or the individual item.":conflict?"That rental is already reserved for the selected date or time. Refresh availability and choose another option.":deliveryCityConstraint?"We couldn't save that delivery city. Select the address from Google’s suggestions and try again.":message;
      return NextResponse.json({ error: customerMessage }, { status: conflict||/available|reserved|blocked|inventory/i.test(message) ? 409 : 400 });
    }

    const booking = Array.isArray(data) ? data[0] : data;
    if (!booking?.booking_id) return NextResponse.json({ error: "The reservation was not created. Please try again." }, { status: 500 });
    if(business){
      const origin=await supabase.rpc("register_booking_confirmation_origin",{p_business:business.id,p_booking:booking.booking_id,p_source:"customer",p_actor:null});
      if(origin.error)throw origin.error;
    }

    const smsConsent=body.smsConsent===true||body.smsConsent==="true";
    const disclosure=webBookingSmsConsentDisclosure(business?.name??"this business");

    const {data:bookingItems,error:bookingItemsError}=await supabase.from("booking_items").select("id,inventory_item_id,unit_price_cents,date_pricing_snapshot").eq("booking_id",booking.booking_id);
    if(bookingItemsError||!bookingItems||bookingItems.length!==pricedItems.length||(!resolvedBundle&&bookingItems.some(line=>{const price=pricedItems.find(item=>item.id===line.inventory_item_id);return !price||line.unit_price_cents!==price.totalUnitPriceCents||line.date_pricing_snapshot?.dateAdjustedBasePriceCents!==price.dateAdjustedBasePriceCents||line.date_pricing_snapshot?.originalBasePriceCents!==price.originalBasePriceCents||line.date_pricing_snapshot?.appliedDateRuleId!==price.appliedDateRuleId;}))){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:"The reservation could not be finalized. Please try again."},{status:500});}
    const bookingItemByInventoryId=new Map(bookingItems.map(item=>[item.inventory_item_id,item.id]));
    if(selectedThemedBanners.length){
      const selections=selectedThemedBanners.map(selection=>({bannerId:selection.bannerId,bookingItemId:bookingItemByInventoryId.get(selection.inventoryItemId!),taxCents:taxCalculation.snapshot.lines.find(line=>line.id===`themed_banner:${selection.bannerId}:${selection.inventoryItemId}`)?.taxCents??0}));
      if(selections.some(selection=>!selection.bookingItemId)){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:"The reservation could not be finalized. Please try again."},{status:500});}
      const {error:bannerReservationError}=await supabase.rpc("add_public_themed_banners_to_booking",{p_booking_id:booking.booking_id,p_selections:selections,p_request_key:themedBannerRequestKey});
      if(bannerReservationError){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:/unavailable|reserved/i.test(bannerReservationError.message)?"That themed banner was just reserved. Choose another design and try again.":"The themed banner could not be reserved. Please try again."},{status:409});}
    }
    const snapshots=await Promise.all(pricedItems.map(item=>supabase.from("booking_items").update({tax_snapshot:taxCalculation.snapshot.lines.find(line=>line.id===item.id),operator_selected:item.operator.selected,operator_mode_snapshot:item.operator.mode,operator_hourly_rate_cents:item.operator.selected?item.operator.rateCents:null,operator_billable_hours:item.operator.selected?item.operator.hours:null,operator_charge_cents:item.operator.chargeCents,option_selections:item.optionSelections,option_adjustment_cents:item.optionAdjustmentCents,standard_rental_hours_snapshot:resolveRentalDurationRules(durationBusinessRules,item).standardRentalHours,additional_hours:item.additionalHours,overnight_selected:item.overnight,duration_adjustment_cents:item.durationAdjustmentCents}).eq("id",bookingItemByInventoryId.get(item.id)!)));
    if(snapshots.some(result=>result.error)){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:"The reservation could not be finalized. Please try again."},{status:500});}
    const {data:createdBooking}=business?await supabase.from("bookings").select("customer_id").eq("id",booking.booking_id).eq("business_id",business.id).single():{data:null};
    try { await saveBookingElectricalSnapshot(supabase,business.id,booking.booking_id,electrical); } catch {
      await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id).eq("business_id",business.id);
      await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);
      return NextResponse.json({error:"Electrical requirements could not be saved. Please try again."},{status:503});
    }
    await supabase.from("bookings").update({power_outlets_required:powerRequirement.hasUnconfiguredItems?null:powerRequirement.totalOutlets,power_requirements_unconfigured:powerRequirement.hasUnconfiguredItems,power_instructions:powerRequirement.instructions.join("\n")||null,power_selection:powerSelection,generator_coverage_confirmed:false}).eq("id",booking.booking_id).eq("business_id",business.id);
    if(business){
      const {error:consentError}=await supabase.rpc("record_web_booking_sms_consent",{p_booking_id:booking.booking_id,p_granted:smsConsent,p_disclosure:disclosure,p_disclosure_version:WEB_BOOKING_SMS_CONSENT_VERSION});
      if(consentError){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:"The reservation consent record could not be saved. Please try again."},{status:500});}
    }
    if(promo?.ok&&business){const {error:reserveError}=await supabase.rpc("reserve_discount_redemption",{p_business_id:business.id,p_discount_id:promo.discountId,p_customer_id:createdBooking?.customer_id??null,p_booking_id:booking.booking_id,p_amount:discountCents});if(reserveError){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:/usage_limit|customer_limit/.test(reserveError.message)?"This promo code has reached its usage limit.":"This promo code could not be reserved. Please try again."},{status:409});}}
    const {error:pricingSnapshotError}=await supabase.from("bookings").update({cancellation_policy_acknowledged:policyAcknowledged,cancellation_policy_acknowledged_at:policyAcknowledged?new Date().toISOString():null,cancellation_policy_text_snapshot:cancellationPolicy?.cancellation_policy_enabled?cancellationPolicy.cancellation_policy_text:null,weather_policy_text_snapshot:weatherPolicy,rental_waiver_policy_text_snapshot:waiverPolicy,rental_terms_acknowledged_at:new Date().toISOString(),tax_snapshot:bindTenantTaxLifecycle(taxCalculation.snapshot,await loadTenantTaxEligibility(supabase,business.id)),taxable_subtotal_cents:taxCalculation.taxableSubtotalCents,deposit_cents:depositCents,balance_due_cents:remainingBalanceCents,subtotal_cents:subtotalCents,tax_cents:taxCents,total_cents:totalCents,operator_total_cents:operatorTotalCents,discount_cents:discountCents,discount_id:promo?.ok?promo.discountId:null,discount_code:promo?.ok?promo.code:null,discount_name:promo?.ok?promo.name:null,discount_snapshot:promo?.ok?promo.snapshot:null,delivery_fee_original_cents:deliveryFeeCents,delivery_fee_cents:deliveryFeeCents,delivery_distance_miles:deliveryQuote?.distanceMiles??null,delivery_pricing_method:deliveryQuote?.snapshot.pricingMethod??null,delivery_rule_snapshot:deliveryRuleSnapshot,delivery_origin_snapshot:deliveryQuote?.snapshot.origin??null,delivery_destination_snapshot:deliveryQuote?.snapshot.destination??null,delivery_inside_service_area:deliveryQuote?.insideServiceArea??null,delivery_calculated_at:deliveryQuote?.snapshot.calculatedAt??null,delivery_provider:deliveryQuote?.snapshot.provider??null,delivery_provider_metadata:deliveryQuote?.snapshot.providerMetadata??null}).eq("id",booking.booking_id);
    if(pricingSnapshotError){await supabase.from("bookings").update({status:"expired"}).eq("id",booking.booking_id);await supabase.from("booking_items").update({status:"expired"}).eq("booking_id",booking.booking_id);return NextResponse.json({error:"The reservation pricing could not be finalized. Please try again."},{status:500});}
    if(business){
      const sessionId=await ensureCheckoutAttributionSession(supabase,business.id,body.attributionSessionId,body.attribution);
      body.attributionSessionId=sessionId??undefined;
      await Promise.allSettled([
        snapshotBookingAttribution(supabase,{businessId:business.id,bookingId:booking.booking_id,sessionId}),
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId,event:"booking_started",bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{item_count:orderedItems.length,delivery_fee_cents:deliveryFeeCents,delivery_distance_miles:deliveryQuote?.distanceMiles??null},bookingTotalCents:totalCents,currency:"USD"}),
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId,event:"checkout_started",bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{item_count:orderedItems.length,source:"server_booking_created"},bookingTotalCents:totalCents,currency:"USD"}),
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId,event:"delivery_address_completed",eventKey:`${booking.booking_id}:delivery_address_completed`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,metadata:{source:"checkout"},bookingTotalCents:totalCents,currency:"USD"}),
      ]);
    }
    if(!onlinePaymentsReady||depositCents===0){
      if(!business)throw Error("Booking workspace is unavailable.");
      const {error:confirmationError}=await supabase.rpc("confirm_legacy_rental_booking",{
        p_business:business.id,p_booking:booking.booking_id,
        p_patch:{deposit_cents:0,amount_paid_cents:0,balance_due_cents:totalCents},
      });
      if(confirmationError)throw confirmationError;
      scheduleBookingPush();
      if(promo?.ok&&business)await supabase.rpc("finalize_discount_redemption",{p_business_id:business.id,p_booking_id:booking.booking_id});
      const jobId=await ensureRentalBookingJob(supabase,booking.booking_id);
      const emailResult=await sendRentalBookingConfirmationEmail(booking.booking_id,jobId);
      if(!emailResult.ok)console.error("Invoice-later rental confirmation email was not delivered",{bookingId:booking.booking_id,reason:emailResult.error});
      const businessEmailResult=await sendRentalBookingBusinessNotification(booking.booking_id,jobId);
      if(!businessEmailResult.ok)console.error("Invoice-later rental business notification was not delivered",{bookingId:booking.booking_id,reason:businessEmailResult.error});
      try{const smsResult=await sendRentalBookingConfirmationSms(booking.booking_id,jobId);if(!smsResult.ok)console.error("Invoice-later rental confirmation SMS was not delivered",{bookingId:booking.booking_id,businessId:business?.id??null});}catch{console.error("Invoice-later rental confirmation SMS failed",{bookingId:booking.booking_id,businessId:business?.id??null});}
      if(business)await Promise.allSettled([
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId:body.attributionSessionId,event:"booking_completed",eventKey:`${booking.booking_id}:booking_completed`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{payment_mode:"invoice_later",item_count:orderedItems.length},bookingTotalCents:totalCents,amountPaidCents:0,currency:"USD"}),
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId:body.attributionSessionId,event:"booking_confirmed",eventKey:`${booking.booking_id}:booking_confirmed`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{payment_mode:"invoice_later"},bookingTotalCents:totalCents,amountPaidCents:0,currency:"USD"}),
        recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId:body.attributionSessionId,event:"lead_submitted",eventKey:`${booking.booking_id}:lead_submitted`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{payment_mode:"invoice_later",item_count:orderedItems.length},bookingTotalCents:totalCents,currency:"USD"}),
      ]);
      return NextResponse.json({paymentMode:"invoice_later",setupService:readAcceptedRentalSetup(taxCalculation.snapshot),bookingId:booking.booking_id,bookingNumber:booking.booking_number});
    }
    const stripe = new Stripe(stripeKey!);
    const checkoutReturnOrigin=resolveTenantCheckoutReturnOrigin({candidateOrigin:request.headers.get("origin"),settings:cancellationPolicy,platformOrigin:siteUrl});
    const successUrl=`${checkoutReturnOrigin.origin}/success?session_id={CHECKOUT_SESSION_ID}`;
    const christmasCheckout=body.offer==="christmas"&&pricedItems.every(item=>item.christmasExtraDays!==null);
    const cancelUrl=checkoutReturnOrigin.usesTenantDomain
      ?`${checkoutReturnOrigin.origin}/cancel${christmasCheckout?"?offer=christmas":""}`
      :business?`${siteUrl}/book/${encodeURIComponent(body.businessSlug!.trim())}${christmasCheckout?"?offer=christmas":""}`:`${siteUrl}/book?cart=${orderedItems.map((item) => `${item.id}:${item.quantity}`).join(",")}&cancelled=1`;
    // The payment amount is the finalized deposit; tax is allocated only from
    // the finalized booking total and tax snapshot, never browser values.
    const checkoutPaymentKey=`public-rental-checkout:${booking.booking_id}`;
    const allocatedTaxCents=depositCents===totalCents?taxCents:0;
    const allocationContract={version:1 as const,flow:"public_rental_checkout" as const,currency:"USD",expectedPaymentCents:depositCents,eligibleChargeCents:depositCents-allocatedTaxCents,eligibleTaxCents:allocatedTaxCents,taxSplitStatus:"available" as const,prohibitedTipsCents:0 as const,prohibitedRefundableSecurityDepositCents:0 as const,prohibitedOverpaymentCents:0 as const};
    const allocation=business?await persistPaymentAllocation(supabase,{businessId:business.id,paymentKey:checkoutPaymentKey,sourceReference:`booking:${booking.booking_id}`,allocation:allocationContract}):null;
    const fee=business?await preparePlatformFee(supabase,{businessId:business.id,idempotencyKey:checkoutPaymentKey,allocation:{eligibleAmountCents:depositCents,excludedAmountCents:0,reason:"allocation_v1"},expiresAt:new Date(Date.now()+30*60_000).toISOString()}):null;
    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: body.email!.trim(),
        customer_creation:"always",
        payment_method_types: ["card"],
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: depositCents,
            product_data: {
              name: `${depositPercent}% Non-Refundable Rental Deposit`,
              description: `Reserves ${christmasCheckout?"December 23–26, 2026":body.rentalDate}. Order total after Servonas promo code: ${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(totalCents / 100)}.`,
            },
          },
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
        metadata: {
          booking_id: String(booking.booking_id),
          ...(business?{business_id:business.id}:{}),
          booking_number: String(booking.booking_number),
          rental_date: String(body.rentalDate),
          ...(christmasCheckout?{rental_offer:"christmas",pickup_date:body.rentalEndDate!}:{}),
          inventory_item_ids: ids.join(","),
          item_count: String(orderedItems.reduce((sum, item) => sum + item.quantity, 0)),
          customer_addon_count:String(addonPayload.reduce((sum,addon)=>sum+addon.quantity,0)),
          subtotal_cents:String(subtotalCents),tax_cents:String(taxCents),total_cents:String(totalCents),discount_cents:String(discountCents),delivery_fee_cents:String(deliveryFeeCents),...(promo?.ok?{discount_id:promo.discountId,discount_code:promo.code,discount_name:promo.name,...(promo.snapshot.tier?{discount_tier_id:promo.snapshot.tier.id}:{})}:{}),
          deposit_cents: String(depositCents),
          ...(fee?.reservationId?{servonas_fee_reservation_id:fee.reservationId}:{}),
          final_payment_authorized:String(depositCents<totalCents),
          ...(validSessionId(body.attributionSessionId)?{attribution_session_id:body.attributionSessionId}:{}),
        },
        payment_intent_data:{setup_future_usage:"off_session",...(fee?.applicationFeeCents?{application_fee_amount:fee.applicationFeeCents,metadata:{servonas_fee_reservation_id:fee.reservationId!}}:{})},
      },business?{stripeAccount:paymentAccount!.provider_account_id!,idempotencyKey:checkoutPaymentKey}:undefined);
      await associatePaymentAllocationCheckout(supabase,{allocationId:allocation?.id??null,businessId:business?.id??"",checkoutSessionId:session.id});
    } catch (stripeError) {
      await supabase.from("bookings").update({ status: "expired" }).eq("id", booking.booking_id);
      await supabase.from("booking_items").update({ status: "expired" }).eq("booking_id", booking.booking_id);
      if(promo?.ok&&business)await supabase.from("discount_redemptions").update({status:"voided"}).eq("business_id",business.id).eq("booking_id",booking.booking_id).eq("status","pending");
      throw stripeError;
    }

    await supabase.from("bookings").update({
      ...(business?{business_id:business.id}:{}),
      stripe_checkout_session_id: session.id,
      deposit_cents: depositCents,
      balance_due_cents: totalCents - depositCents,
    }).eq("id", booking.booking_id);
    if(business)await Promise.allSettled([
      recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId:body.attributionSessionId,event:"checkout_started",eventKey:`${booking.booking_id}:checkout_started`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{item_count:orderedItems.length},bookingTotalCents:totalCents,amountPaidCents:depositCents,currency:"USD"}),
      recordBookingFunnelEvent(supabase,{businessId:business.id,sessionId:body.attributionSessionId,event:"payment_started",eventKey:`${booking.booking_id}:payment_started`,bookingId:booking.booking_id,customerId:createdBooking?.customer_id??null,inventoryItemId:orderedItems[0]?.id??null,metadata:{payment_mode:"stripe"},bookingTotalCents:totalCents,amountPaidCents:depositCents,currency:"USD"}),
    ]);

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Checkout error:", error);
    return NextResponse.json({ error: "Something went wrong while opening secure checkout." }, { status: 500 });
  }
}
