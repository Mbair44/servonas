export function rentalQuantityLimit(item:{stockQuantity:number;allowQuantity:boolean}){
 return Math.max(0,Math.min(Number(item.stockQuantity)||0,item.allowQuantity?Number(item.stockQuantity)||0:1));
}
export function normalizeRentalQuantity(value:string|number,limit:number){
 const parsed=typeof value==='number'?value:Number.parseInt(value,10);
 if(!Number.isFinite(parsed))return 0;
 return Math.max(0,Math.min(Math.floor(parsed),Math.max(0,limit)));
}
