import {loadAmendmentReview} from "@/lib/bookingManage/amendmentReview";
import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {packageWebEditorEnabled} from "@/lib/bookingManage/packageAmendmentGate";
import {loadRemovalContext,planStandaloneRemoval} from "@/lib/bookingManage/packageRemovalPreview";
import {dateInTimeZone} from "@/lib/bookingTime";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request:Request,{params}:{params:Promise<{businessSlug:string}>}) {
 const {businessSlug}=await params,{business,role}=await requireWorkspace(businessSlug);
 if(!["owner","admin"].includes(role)||!packageWebEditorEnabled(business.id))
  return NextResponse.json({error:"Editor unavailable."},{status:403});
 const db=getSupabaseAdmin(), bookingId=new URL(request.url).searchParams.get("bookingId");
 if(!db||!bookingId||!uuid.test(bookingId))return NextResponse.json({error:"Invalid booking."},{status:400});
 try {
  const {booking,items,context}=await loadRemovalContext(db,business.id,bookingId);
  const reviewReasons=await loadAmendmentReview(db,business.id,bookingId,booking.job_id);
  const {data:existingImages,error:imageError}=await db.from("inventory_items").select("id,name,image_url")
   .eq("business_id",business.id).in("id",[...new Set(items.map(x=>x.inventory_item_id))]);
  if(imageError)throw new Error("Rental item details are unavailable.");
  const images=new Map((existingImages??[]).map(x=>[x.id,x.image_url]));
  const names=new Map((existingImages??[]).map(x=>[x.id,x.name]));
  const [catalog,profiles,requirements,options]=await Promise.all([
   db.from("inventory_items").select("id,name,category,daily_price_cents,image_url,allow_quantity,power_outlets_required,stock_quantity")
    .eq("business_id",business.id).eq("active",true).order("name").limit(1000),
   db.from("rental_power_profiles").select("inventory_item_id,state").eq("business_id",business.id),
   db.from("rental_listing_inventory_requirements").select("listing_inventory_item_id,resource_inventory_item_id,quantity_required").eq("business_id",business.id),
   db.from("inventory_item_booking_options").select("inventory_item_id").eq("business_id",business.id).eq("required",true),
  ]);
  if([catalog,profiles,requirements,options].some(x=>x.error))throw new Error("Catalog unavailable.");
  const profile=new Map((profiles.data??[]).map(x=>[x.inventory_item_id,x.state]));
  const required=new Set((requirements.data??[]).map(x=>x.listing_inventory_item_id));
  const excluded=new Set((options.data??[]).map(x=>x.inventory_item_id));
  const {data:settings,error:settingsError}=await db.from("booking_settings").select("buffer_minutes,timezone").eq("business_id",business.id).maybeSingle();
  if(settingsError||!settings)throw new Error("Availability settings are unavailable.");
  const requirementsByItem=requirements.data??[];
  const resourceIds=[...new Set(requirementsByItem.map(x=>x.resource_inventory_item_id))];
  const start=new Date(booking.rental_starts_at),end=new Date(booking.rental_ends_at),buffer=Number(settings.buffer_minutes??60)*60000;
  const from=new Date(start.getTime()-buffer).toISOString(),to=new Date(end.getTime()+buffer).toISOString();
  const [windows,holds,blocks,resources]=await Promise.all([
   db.rpc("public_rental_availability_windows",{p_business:business.id,p_resources:resourceIds,p_start:from,p_end:to}),
   db.from("booking_amendment_inventory_holds").select("resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at,booking_amendments!inner(booking_id,status,expires_at)")
    .eq("business_id",business.id).in("resource_inventory_item_id",resourceIds)
    .in("booking_amendments.status",["pending_payment","payment_processing"]).gt("booking_amendments.expires_at",new Date().toISOString())
    .lt("rental_starts_at",to).gt("rental_ends_at",from),
   db.from("blocked_dates").select("inventory_item_id,blocked_date").eq("business_id",business.id)
    .gte("blocked_date",dateInTimeZone(start,settings.timezone??"America/Phoenix"))
    .lte("blocked_date",dateInTimeZone(end,settings.timezone??"America/Phoenix")),
   db.from("inventory_items").select("id,stock_quantity,active").eq("business_id",business.id).in("id",resourceIds),
  ]);
  // Display estimates only. The canonical preview and commit recheck under locks.
  const unknown=[windows,holds,blocks,resources].some(x=>x.error)||[windows,holds,blocks,resources,requirements].some(x=>(x.data?.length??0)>=1000);
  const used=new Map<string,number>();
  for(const w of windows.data??[])used.set(w.resource_inventory_item_id,(used.get(w.resource_inventory_item_id)??0)+Number(w.quantity));
  for(const h of holds.data??[])used.set(h.resource_inventory_item_id,(used.get(h.resource_inventory_item_id)??0)+Number(h.quantity));
  const stock=new Map((resources.data??[]).filter(r=>r.active).map(r=>[r.id,Number(r.stock_quantity)]));
  const blocked=new Set((blocks.data??[]).map(r=>r.inventory_item_id));
  const availability=(id:string,allow:boolean)=>{
   const needs=requirementsByItem.filter(r=>r.listing_inventory_item_id===id);
   if(unknown||!needs.length)return null;
   if(blocked.has(id)||needs.some(r=>blocked.has(r.resource_inventory_item_id)))return 0;
   return Math.max(0,Math.min(allow?Infinity:1,...needs.map(r=>Math.floor(Math.max(0,(stock.get(r.resource_inventory_item_id)??0)-(used.get(r.resource_inventory_item_id)??0))/Number(r.quantity_required)))));
  };
  const products=(catalog.data??[]).filter(x=>(profile.get(x.id)??(x.power_outlets_required===0?"nonpowered":"unknown"))==="nonpowered"&&required.has(x.id)&&!excluded.has(x.id))
   .map(x=>({id:x.id,name:x.name,category:x.category,priceCents:x.daily_price_cents,imageUrl:x.image_url,allowQuantity:x.allow_quantity,availableQuantity:availability(x.id,x.allow_quantity)}));
  const lines=items.map(item=>{
   let removable=false;
   try{planStandaloneRemoval({item,...context,quantity:1});removable=true;}catch{}
   return {id:item.id,productId:item.inventory_item_id,name:item.item_name_snapshot?.trim()||names.get(item.inventory_item_id)?.trim()||"Rental item",quantity:item.quantity,
    unitPriceCents:item.unit_price_cents,imageUrl:images.get(item.inventory_item_id)??null,removable};
  });
  const accepted=booking.assisted_pricing_snapshot?.rentalAmendmentCurrent??booking.assisted_pricing_snapshot;
  const subtotal=Number(booking.subtotal_cents),discount=Number(accepted?.discountCents??booking.discount_cents);
  const basis=subtotal>0?Math.round(discount*10000/subtotal):0;
  if(!Number.isSafeInteger(basis)||basis<0||basis>10000||Math.round(subtotal*basis/10000)!==discount)
   throw new Error("The historical discount requires review.");
  return NextResponse.json({reviewReasons,bookingId,bookingNumber:booking.booking_number,lines,products,discountBasisPoints:basis,
   totalCents:booking.total_cents,paidCents:booking.amount_paid_cents,balanceDueCents:booking.balance_due_cents,
   taxCents:booking.tax_cents},{headers:{"Cache-Control":"no-store"}});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Editor unavailable."},{status:409});}
}
