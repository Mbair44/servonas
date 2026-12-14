import type {PublicRentalItem,LandingPageConfig} from "./rentalLandingPages";
import type {loadPublicRentalPackages} from "./publicRentalPackages";
import {isStandaloneFurnitureCategory} from "./standaloneFurnitureEligibility";

type ResolvedPackage=Awaited<ReturnType<typeof loadPublicRentalPackages>>[number];
type FurnitureItem=PublicRentalItem&{category?:string|null};

export function categoryLandingPackages(page:LandingPageConfig,packages:ResolvedPackage[],items:FurnitureItem[]){
 const byId=new Map(items.filter(item=>item.active!==false).map(item=>[item.id,item]));
 const categoryIds=new Set([page.category_id,...(page.selected_category_ids??[])]);
 return packages.filter(pkg=>pkg.items.length>0&&pkg.items.every(component=>{
  const item=byId.get(component.inventoryItemId);
  return item&&isStandaloneFurnitureCategory(item.category);
 })&&pkg.items.some(component=>categoryIds.has(byId.get(component.inventoryItemId)?.category_id??""))).map(pkg=>pkg.card);
}
