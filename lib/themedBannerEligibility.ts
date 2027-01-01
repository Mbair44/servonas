export type BannerChoice={id:string;catalogId:string;name:string;description:string|null;imageUrl:string|null;unitPriceCents:number;inventoryItemId:string;isTaxable:boolean;taxCode:string|null};
export function bannerMatches(rows:any[],inventoryIds:string[],date:string):BannerChoice[]{
 const selected=new Set(inventoryIds);
 return rows.flatMap(row=>{
  const catalog=Array.isArray(row.job_addon_catalog)?row.job_addon_catalog[0]:row.job_addon_catalog;
  if(!catalog?.is_active||!catalog.customer_visible||catalog.visibility!=="public_future"||
    row.available_from&&row.available_from>date||row.available_until&&row.available_until<date)return [];
  const links=Array.isArray(row.rental_themed_banner_compatible_inventory)?row.rental_themed_banner_compatible_inventory:[row.rental_themed_banner_compatible_inventory];
  return links.filter((link:any)=>link&&selected.has(link.inventory_item_id)).map((link:any)=>({
   id:row.id,catalogId:catalog.id,name:catalog.name,description:catalog.public_description??null,imageUrl:catalog.image_url??null,
   unitPriceCents:Number(catalog.default_unit_price_cents),isTaxable:Boolean(catalog.is_taxable),taxCode:catalog.tax_code??null,inventoryItemId:link.inventory_item_id
  }));
 });
}
export async function loadBannerMatches(db:any,businessId:string,ids:string[],date:string){
 const {data,error}=await db.from("rental_themed_banners").select("id,available_from,available_until,job_addon_catalog!inner(id,name,public_description,image_url,default_unit_price_cents,is_taxable,tax_code,is_active,customer_visible,visibility),rental_themed_banner_compatible_inventory!inner(inventory_item_id)")
 .eq("business_id",businessId).eq("job_addon_catalog.business_id",businessId).eq("rental_themed_banner_compatible_inventory.business_id",businessId).or(`available_from.is.null,available_from.lte.${date}`).or(`available_until.is.null,available_until.gte.${date}`);
 if(error)throw Error("Banner compatibility could not be verified.");
 return bannerMatches(data??[],ids,date);
}
