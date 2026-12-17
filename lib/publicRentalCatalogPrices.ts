// Short lived display cache, scoped to this browser module. Checkout and payment
// always resolve prices and inventory again on the server.
const cache=new Map<string,{expiresAt:number;prices:Record<string,any>}>();
const lifetimeMs=15_000;
export function getCatalogPrices(key:string){
 const entry=cache.get(key);
 if(!entry||entry.expiresAt<=Date.now()){cache.delete(key);return null;}
 return entry.prices;
}
export function rememberCatalogPrices(key:string,prices:Record<string,any>){
 cache.set(key,{prices,expiresAt:Date.now()+lifetimeMs});
 if(cache.size>12)cache.delete(cache.keys().next().value!);
}
