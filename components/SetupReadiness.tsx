import type {SupabaseClient} from "@supabase/supabase-js";
import {customerOnboardingReadiness} from "@/lib/customerOnboardingReadiness";

export async function SetupReadiness({db,businessId,journey}:{db:SupabaseClient;businessId:string;journey:string}){
 const [site,items,account,bookings]=await Promise.all([
  db.from("business_website_settings").select("status").eq("business_id",businessId).maybeSingle(),
  db.from("inventory_items").select("id",{count:"exact",head:true}).eq("business_id",businessId).eq("active",true),
  db.from("business_payment_accounts").select("onboarding_status,charges_enabled,payouts_enabled").eq("business_id",businessId).eq("provider","stripe").maybeSingle(),
  db.from("bookings").select("id",{count:"exact",head:true}).eq("business_id",businessId)
 ]);
 if(site.error||items.error||account.error)return <p role="status">Readiness is temporarily unavailable.</p>;
 const status=customerOnboardingReadiness({journey,websiteStatus:site.data?.status??null,
  activeInventory:items.count,paymentAccount:account.data,operationsConfirmed:false,paymentPolicyConfirmed:false,
  stripeConfigured:Boolean(process.env.STRIPE_SECRET_KEY)});
 return <section className="setup-readiness"><h3>Launch checklist</h3><ul>
  <li>Business profile — saved</li>
  <li>Website branding — review in website settings</li>
  <li>Rental inventory — {status.inventoryReady?"items added":"needed"}</li>
  <li>Delivery and service area — review needed</li>
  <li>Pricing, policies and tax — confirmation needed</li>
  <li>Website — {status.website.replaceAll("_"," ")}</li>
  <li>Bookings — {status.bookingReady?"ready":"operations review needed"}</li>
  <li>Stripe — {status.stripeReady?"connected":"optional / not ready"}</li>
  <li>Online payments — {status.onlinePaymentReady?"ready":"not ready"}</li>
  <li>First booking — {bookings.error?"unavailable":(bookings.count??0)>0?"received":"pending"}</li>
 </ul></section>;
}
