import {verifyCheckoutDeliveryAddress} from "@/lib/checkoutDeliveryAddress";
import {verifyLiveWebsiteBooking} from "@/lib/website-builder/booking-server";
import {CheckoutTiming} from "@/lib/checkoutTiming";
import {NextResponse} from "next/server";
import {notifyCheckoutTaxReview} from "@/lib/checkoutTaxNotification";
import {loadPublicBookingSettings} from "@/app/book/[businessSlug]/loadPublicBookingData";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {mixedPackageCheckoutEnabled,mixedPackageCheckoutDisabledMessage,standalonePackageCheckoutEnabled} from "@/lib/mixedCheckoutGate";
import {parseRentalSelections} from "@/lib/mixedRentalCart";
import {quoteMixedCheckout} from "@/lib/mixedCheckoutQuote";
import {issueMixedCheckoutIdentity,acceptServerMixedCheckout,verifyMixedCheckoutIdentity,identityFieldFingerprints,identityFieldMismatches} from "@/lib/mixedCheckoutIdentity";
import {startOrRecoverMixedStripe} from "@/lib/mixedCheckoutStripe";
import {stripeClient} from "@/lib/stripeConnect";
import {rentalPublicPaymentPolicy} from "@/lib/rentalPaymentPolicy";
import {verifyCheckoutPlace} from "@/lib/checkoutGooglePlace";
import {readAcceptedRentalSetup} from "@/lib/rentalSetupService";
import {randomUUID} from "node:crypto";
import {setupServiceCheckoutEnabledForBusiness} from "@/lib/setupCheckoutGate";
import {isStandalonePackageQuote} from "@/lib/standaloneFurnitureEligibility";
import {resolveTenantCheckoutReturnOrigin} from "@/lib/tenantCheckoutOrigin";
import {checkoutAttemptId,logCheckoutStage,safeCheckoutErrorCode,safeProviderErrorDetails} from "@/lib/checkoutObservability";
import {PACKAGE_SETUP_UNAVAILABLE_MESSAGE} from "@/lib/packageSetupRestriction";
import {authoritativeQuoteFailureMessage,isDeliveryQuoteFailure} from "@/lib/deliveryQuote";

/**
 * Browser entry point for the mixed checkout contract.  The release gate is
 * deliberately checked before accepting any customer payload; enabling this
 * route therefore requires an explicit server deployment configuration.
 * Quote acceptance/reservation/payment remain in the transactional services.
 */
export async function POST(request: Request, {params}:{params:Promise<{businessSlug:string}>}) {
  const {businessSlug}=await params;
  const attemptId=checkoutAttemptId(request.headers.get("x-checkout-attempt-id"));
  const startedAt=Date.now(),timing=new CheckoutTiming("mixed_quote");
  logCheckoutStage("route_entered",{attemptId,outcome:"received"});
  const settings=await loadPublicBookingSettings(businessSlug);
  if (!settings) return NextResponse.json({error:"Booking page not found."},{status:404});
  const db=getSupabaseAdmin();
  if (!db) return NextResponse.json({error:"Checkout is temporarily unavailable."},{status:503});
  const secret=process.env.MIXED_CHECKOUT_IDENTITY_SECRET||process.env.CHECKOUT_IDENTITY_SECRET;
  if (!secret || secret.length<32) return NextResponse.json({error:"Checkout is temporarily unavailable."},{status:503});
  let body:Record<string,unknown>;
  try { body=await request.json(); } catch { return NextResponse.json({error:"Review your checkout details and try again."},{status:400}); }
  if(body.websiteBookingProof!==undefined&&!await verifyLiveWebsiteBooking(body.websiteBookingProof,businessSlug,settings.business_id))
    return NextResponse.json({error:"Website booking identity changed."},{status:409});
  let standaloneCandidate=false;
  try {
    const selections=parseRentalSelections(body.selections);
    // Standalone release is intentionally package-only. A package combined
    // with a direct rental is mixed checkout and must use its own gate.
    standaloneCandidate=selections.length>0&&selections.some(line=>line.kind==="package")&&selections.every(line=>line.kind!=="rental");
  } catch { /* authoritative quote validation follows */ }
  const standaloneAllowed=standaloneCandidate&&standalonePackageCheckoutEnabled(settings.business_id);
  if (!standaloneAllowed&&!mixedPackageCheckoutEnabled(settings.business_id)) {
    return NextResponse.json({error:mixedPackageCheckoutDisabledMessage,code:"MIXED_CHECKOUT_DISABLED"},{status:409,headers:{"Cache-Control":"no-store"}});
  }
  const action=body.action==="quote"?"quote":body.action==="submit"?"submit":null;
  if (!action) return NextResponse.json({error:"A checkout action is required."},{status:400});
  const sessionCookie=request.headers.get("cookie")?.match(/(?:^|;\s*)servonas-mixed-checkout=([^;]+)/)?.[1];
  const sessionId=sessionCookie&&/^[a-f0-9-]{36}$/i.test(sessionCookie)?sessionCookie:randomUUID();
  const destination=body.destination;
  if(!destination||typeof destination!=="object")return NextResponse.json({error:"Enter a delivery address before continuing."},{status:400});
  const d=destination as Record<string,unknown>;
  const entered={streetAddress:String(d.streetAddress??d.address??""),city:String(d.city??""),state:String(d.state??""),postalCode:String(d.postalCode??d.zipCode??""),country:String(d.country??"US"),formattedAddress:String(d.formattedAddress??d.streetAddress??d.address??""),unit:"",latitude:null,longitude:null};
  if(!entered.streetAddress||!entered.city||!entered.postalCode)return NextResponse.json({error:"Enter a complete delivery address."},{status:400});
  try {
    const placeId=typeof body.googlePlaceId==="string"?body.googlePlaceId.trim():"";
    const verified=await timing.measure("address",()=>verifyCheckoutDeliveryAddress(businessSlug,{
   address:entered.streetAddress,city:entered.city,zipCode:entered.postalCode
  },placeId));
  if(!verified)return NextResponse.json({error:"Confirm the current delivery address before continuing."},{status:400});
    const {selections,start,end,promoCode,email,setupSelected,setupProductIds,options,operators,themedBanners,themedBannerSelections,additionalHours,overnight,offer}=body;
    let normalizedSetupProductIds=setupProductIds;
    if(typeof normalizedSetupProductIds==="string"){
      try{normalizedSetupProductIds=JSON.parse(normalizedSetupProductIds);}catch{throw Error("Per-product setup selection is unavailable.");}
    }
    const quoteRequest={powerNeed:body.powerNeed,selections,start,end,promoCode,email,setupSelected,setupProductIds:normalizedSetupProductIds,options,operators,themedBanners,themedBannerSelections,additionalHours,overnight,offer};
    const {data:account,error:accountError}=await db.from("business_payment_accounts")
      .select("provider_account_id,charges_enabled,payouts_enabled,onboarding_status").eq("business_id",settings.business_id).eq("provider","stripe").maybeSingle();
    if(accountError)throw Error("The payment account could not be verified.");
    const accountId=rentalPublicPaymentPolicy({depositPercent:100,stripeSecretConfigured:Boolean(process.env.STRIPE_SECRET_KEY),paymentAccount:account}).onlinePaymentsReady?account?.provider_account_id??null:null;
    // Always regenerate the quote on the server. Submit must not authorize or
    // price from a reduced/stale browser copy of the quote; the signed token
    // below is checked against this same authoritative result.
    logCheckoutStage("quote_started",{attemptId,businessId:settings.business_id});
    const quote=await quoteMixedCheckout(db,{businessId:settings.business_id,destination:verified,onlinePaymentsReady:Boolean(accountId),connectedAccountId:accountId??undefined,timing},quoteRequest as never) as Record<string,unknown>;
    const warnings=(quote.snapshot as {providerMetadata?:{classificationWarnings?:Array<{reference:string;taxCode:string;reason:string}>}}|undefined)?.providerMetadata?.classificationWarnings;
    if(warnings?.length){
      const notification=await notifyCheckoutTaxReview({businessId:settings.business_id,businessSlug,kind:"exemption",warnings});
      if(notification.status==="failed")throw Error("Sales tax review is temporarily unavailable.");
    }
    logCheckoutStage("quote_completed",{attemptId,businessId:settings.business_id,durationMs:Date.now()-startedAt});
    if(!quote||typeof quote!=="object")throw Error("Review your checkout quote and try again.");
    const publicSchedule=quote.schedule as Record<string,unknown>|undefined;
    if(!quote.seasonalOffer&&publicSchedule?.eventDate!==publicSchedule?.pickupDate)throw Error("Online booking is available for one rental day. Call or text the business for a multi-day rental.");
    if (standaloneAllowed) {
      if(!isStandalonePackageQuote(quote.lines))throw Error("The selected package contents could not be verified.");
    }
    const window={selections,firstName:body.firstName,lastName:body.lastName,email,phone:body.phone,address:verified.streetAddress,city:verified.city,zipCode:verified.postalCode,rentalDate:String((quote.schedule as Record<string,unknown>)?.eventDate),rentalEndDate:String((quote.schedule as Record<string,unknown>)?.pickupDate),startTime:String((quote.schedule as Record<string,unknown>)?.eventStartTime),endTime:String((quote.schedule as Record<string,unknown>)?.pickupTime),...(quote.seasonalOffer&&typeof quote.seasonalOffer==="object"?{seasonalOffer:(quote.seasonalOffer as Record<string,unknown>).code}:{} )};
    const context={businessId:settings.business_id,verifiedCheckoutSessionId:sessionId,expiresAt:action==="quote"?Date.now()+30*60_000:Number(body.expiresAt)};
    if(action==="quote"){
      const token=issueMixedCheckoutIdentity(secret,context,{window,quote,account:accountId});
      const response=NextResponse.json({quote,identity:token,expiresAt:context.expiresAt,checkoutSessionId:sessionId,identityDiagnostics:identityFieldFingerprints(secret,context,{window,quote,account:accountId})},{headers:{"Cache-Control":"no-store",...timing.headers()}});
      response.cookies.set("servonas-mixed-checkout",sessionId,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:1800,path:"/"});
      return response;
    }
    if(body.agreementAccepted!==true&&body.agreementAccepted!=="true")
      throw Error("Please accept the rental agreement and safety rules.");
    const token=String(body.identity??"");
    const accepted={window,quote,account:accountId};
    const diagnosticMismatches=body.identityDiagnostics&&typeof body.identityDiagnostics==="object"
      ?identityFieldMismatches(body.identityDiagnostics as Record<string,string>,identityFieldFingerprints(secret,context,accepted)) : [];
    if(diagnosticMismatches.length)logCheckoutStage("failed",{attemptId,outcome:"rejected",errorCode:`identity_fields:${diagnosticMismatches.join(",")}`});
    verifyMixedCheckoutIdentity(secret,context,accepted,token);
    logCheckoutStage("identity_verified",{attemptId,businessId:settings.business_id});
    if(!setupServiceCheckoutEnabledForBusiness(settings.business_id)&&readAcceptedRentalSetup((quote as Record<string,unknown>).snapshot)?.selected)
      throw Error("Setup service checkout is not enabled.");
    const acceptedResult=await acceptServerMixedCheckout(db,secret,context,accepted,token,attemptId);
    logCheckoutStage("reservation_completed",{attemptId,businessId:settings.business_id,bookingId:acceptedResult.bookingId,outcome:acceptedResult.status});
    if(acceptedResult.status==="invoice_later"||acceptedResult.status==="finalized"){
      const {data:booking}=await db.from("bookings").select("booking_number").eq("business_id",settings.business_id).eq("id",acceptedResult.bookingId).single();
      return NextResponse.json({status:acceptedResult.status,bookingId:acceptedResult.bookingId,bookingNumber:booking?.booking_number},{headers:{"Cache-Control":"no-store"}});
    }
    const platformOrigin=process.env.NEXT_PUBLIC_SITE_URL||new URL(request.url).origin;
    const {data:websiteSettings,error:websiteSettingsError}=await db.from("business_website_settings")
      .select("custom_domain,domain_status,status")
      .eq("business_id",settings.business_id)
      .maybeSingle();
    if(websiteSettingsError)throw Error("The booking website could not be verified.");
    const checkoutReturnOrigin=resolveTenantCheckoutReturnOrigin({
      candidateOrigin:request.headers.get("origin")??new URL(request.url).origin,
      settings:websiteSettings,
      platformOrigin,
    });
    const successUrl=`${checkoutReturnOrigin.origin}/success?session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl=checkoutReturnOrigin.usesTenantDomain
      ?`${checkoutReturnOrigin.origin}/cancel`
      :`${platformOrigin}/book/${encodeURIComponent(businessSlug)}/booking`;
    const payment=await startOrRecoverMixedStripe(db,stripeClient(),{businessId:settings.business_id,bookingId:acceptedResult.bookingId,successUrl,cancelUrl,attemptId});
    logCheckoutStage("stripe_session_completed",{attemptId,businessId:settings.business_id,bookingId:acceptedResult.bookingId,outcome:payment.kind,durationMs:Date.now()-startedAt});
    logCheckoutStage("response_sent",{attemptId,businessId:settings.business_id,bookingId:acceptedResult.bookingId,outcome:payment.kind});
    return NextResponse.json({status:payment.kind,...(payment.kind==="checkout"?{url:payment.url}:{}),bookingId:acceptedResult.bookingId},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    const deliveryFailure=isDeliveryQuoteFailure(error);
    const message=error instanceof Error&&error.message===PACKAGE_SETUP_UNAVAILABLE_MESSAGE
      ?PACKAGE_SETUP_UNAVAILABLE_MESSAGE:authoritativeQuoteFailureMessage(error);
    const stage=error&&typeof error==="object"&&"stage" in error&&typeof error.stage==="string"?error.stage:null;
    logCheckoutStage("failed",{attemptId,outcome:"rejected",durationMs:Date.now()-startedAt,errorCode:deliveryFailure?"delivery_quote_failed":stage??"authoritative_quote_failed",providerErrorCode:safeCheckoutErrorCode(error),...safeProviderErrorDetails(error)});
    return NextResponse.json({error:message,code:"MIXED_CHECKOUT_REJECTED"},{status:409,headers:{"Cache-Control":"no-store"}});
  }
}
