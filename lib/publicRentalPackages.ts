import type {SupabaseClient} from "@supabase/supabase-js";
import {resolveRentalBundle,type BundleAddon,type BundleGroup} from "./rentalBundleResolver.ts";

export type PublicRentalPackage={
 id:string;name:string;description:string|null;imageUrl:string|null;category:string|null;
 weekdayCents:number;weekendCents:number;individualValueCents:number;
 components:{name:string;quantity:number}[];checkoutUpsellEligible?:boolean;
};
type Inventory={id:string;name:string;category:string|null;daily_price_cents:number;stock_quantity:number;allow_quantity:boolean};
type PackageRow={
 id:string;name:string;description:string|null;image_url:string|null;weekday_price_cents:number;weekend_price_cents:number;
 business_id:string;status:string;customer_visible:boolean;checkout_upsell_eligible?:boolean;allow_promotional_discounts?:boolean;updated_at?:string;
 rental_bundle_groups:(Omit<BundleGroup,"items">&{business_id:string;rental_bundle_group_items:(BundleGroup["items"][number]&{business_id:string})[]})[];
 rental_bundle_addons:(BundleAddon&{business_id:string})[];
};

export function publicFixedPackage(row:PackageRow,businessId:string,inventory:Inventory[]){
 if(row.business_id!==businessId||row.status!=="published"||row.customer_visible!==true)return null;
 const groups=row.rental_bundle_groups??[],addons=row.rental_bundle_addons??[];
 if(!groups.length||groups.some(group=>group.business_id!==businessId||group.selection_mode!=="fixed"||
   !group.rental_bundle_group_items.length||group.rental_bundle_group_items.some(item=>item.business_id!==businessId))||
   addons.some(addon=>addon.business_id!==businessId))return null;
 const bundle={...row,allow_promotional_discounts:false};
 const resolve=(rentalDate:string)=>resolveRentalBundle({bundle,groups:groups.map(group=>({...group,items:group.rental_bundle_group_items})),
  addons:addons.filter(addon=>addon.is_required),selectedGroupItems:{},selectedAddonItems:[],rentalDate});
 try{
  const weekday=resolve("2026-01-05"),weekend=resolve("2026-01-03");
  const byId=new Map(inventory.map(item=>[item.id,item]));
  const components=weekday.items.map(item=>({item,product:byId.get(item.inventoryItemId)}));
  if(!components.length||components.length>50||components.some(({item,product})=>!product||!Number.isSafeInteger(item.quantity)||
   item.quantity<1||item.quantity>10000||item.quantity>product.stock_quantity||(!product.allow_quantity&&item.quantity!==1)))return null;
  const categories=new Set(components.map(({product})=>product!.category));
  const card:PublicRentalPackage={
   id:row.id,name:row.name,description:row.description,imageUrl:row.image_url,category:categories.size===1?[...categories][0]:null,
   weekdayCents:weekday.rentalSubtotalCents,weekendCents:weekend.rentalSubtotalCents,
   individualValueCents:components.reduce((sum,{item,product})=>sum+item.quantity*product!.daily_price_cents,0),
   components:components.map(({item,product})=>({name:product!.name,quantity:item.quantity})),
  };
  card.checkoutUpsellEligible=row.checkout_upsell_eligible===true;
  return {card,items:weekday.items,priceForDate:(date:string)=>resolve(date).rentalSubtotalCents,allowPromotions:row.allow_promotional_discounts===true,revision:row.updated_at};
 }catch{return null;}
}

const columns="id,business_id,status,customer_visible,checkout_upsell_eligible,name,description,image_url,weekday_price_cents,weekend_price_cents,allow_promotional_discounts,updated_at,rental_bundle_groups(id,business_id,selection_mode,min_selections,max_selections,rental_bundle_group_items(business_id,inventory_item_id,quantity,upgrade_price_cents)),rental_bundle_addons(business_id,inventory_item_id,quantity,price_adjustment_cents,is_required)";
export function missingPublicPackageSchema(error:{code?:string;message?:string}){
 return ["42P01","42703","PGRST204","PGRST205","PGRST200"].includes(error.code??"")&&
  /rental_bundle[s_]|customer_visible|display_order|image_url/.test(error.message??"");
}

export async function loadPublicRentalPackages(db:SupabaseClient,businessId:string,packageId?:string|string[]){
 let query=db.from("rental_bundles").select(columns).eq("business_id",businessId).eq("status","published").eq("customer_visible",true)
  .order("display_order").order("id").limit(typeof packageId==="string"?1:100);
 if(typeof packageId==="string")query=query.eq("id",packageId);
 else if(packageId?.length)query=query.in("id",packageId);
 const {data,error}=await query;
 if(error){if(missingPublicPackageSchema(error))return [];throw error;}
 if(!data?.length)return [];
 const packages=data as PackageRow[];
 const ids=[...new Set(packages.flatMap(row=>[
  ...row.rental_bundle_groups.flatMap(group=>group.rental_bundle_group_items.map(item=>item.inventory_item_id)),
  ...row.rental_bundle_addons.filter(addon=>addon.is_required).map(addon=>addon.inventory_item_id),
 ]))];
 const inventory:Inventory[]=[];
 for(let offset=0;offset<ids.length;offset+=100){
  const {data:rows,error:inventoryError}=await db.from("inventory_items").select("id,name,category,daily_price_cents,stock_quantity,allow_quantity")
   .eq("business_id",businessId).eq("active",true).in("id",ids.slice(offset,offset+100));
  if(inventoryError)throw inventoryError;
  inventory.push(...(rows??[]));
 }
 return packages.flatMap(row=>{const fixed=publicFixedPackage(row,businessId,inventory);return fixed?[fixed]:[];});
}

export function publicPackageSavings(individualValue:number,price:number){
 return Math.max(0,individualValue-price);
}
