import {availableListingQuantity} from "./rentalSharedInventory.ts";

export function packagePreviewSchedule(start:string,end:string) {
 const valid=(value:string)=>{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))return false;
  const date=new Date(value+"Z");
  return Number.isFinite(+date)&&date.toISOString().slice(0,16)===value;
 };
 if(!valid(start)||!valid(end)||end<=start||Date.parse(end+"Z")-Date.parse(start+"Z")>31*86400000)
  throw Error("Choose a valid rental period of up to 31 days.");
 return {eventDate:start.slice(0,10),eventStartTime:start.slice(11),pickupDate:end.slice(0,10),pickupTime:end.slice(11)};
}

export function summarizePackageAvailability(resources:{inventoryItemId:string;name:string;required:number;stock:number;available:number}[]) {
 const listing={id:"package",name:"Package",required_inventory:resources.map(row=>({inventoryItemId:row.inventoryItemId,quantityRequired:row.required}))};
 const capacity=(field:"stock"|"available")=>resources.length?availableListingQuantity(listing,Object.fromEntries(resources.map(row=>[row.inventoryItemId,row[field]]))):0;
 const available=capacity("available");
 return {capacity:capacity("stock"),available,limiting:resources.filter(row=>Math.floor(row.available/row.required)===available).map(row=>row.name)};
}
