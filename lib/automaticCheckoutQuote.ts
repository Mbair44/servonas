export type ExpiringQuote={expiresAt:number};

/** Keep the key limited to fields consumed by pricing or the signed identity. */
export function checkoutPricingKey(payload:Record<string,unknown>,mixed:boolean):string {
  const fields=["businessSlug","rentalDate","rentalEndDate","startTime","endTime","offer","items","selections",
    "options","operators","customerCatalogAddons","themedBannerSelections","setupSelected","setupProductIds",
    "powerNeed","promoCode","email","address","city","zipCode","googlePlaceId",
    ...(mixed?["firstName","lastName","phone"]:[])];
  const unordered=new Set(["items","selections","options","operators","customerCatalogAddons","setupProductIds"]);
  const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):
    value&&typeof value==="object"?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
  return JSON.stringify(fields.map(field=>{
    const value=payload[field];
    if(unordered.has(field)&&Array.isArray(value))return [field,value.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))];
    return [field,canonical(value)??null];
  }));
}

/** One active request and a small, per-checkout cache. Responses from canceled
 * requests cannot populate the cache or become current. */
export class AutomaticCheckoutQuoteStore<T extends ExpiringQuote> {
  private cache=new Map<string,T>();
  private active:{key:string;controller:AbortController;promise:Promise<T>}|null=null;
  constructor(private now:()=>number=Date.now){}
  cancel(){
    this.active?.controller.abort();
    this.active=null;
  }
  clear(key:string){this.cache.delete(key);}
  request(key:string,fetchQuote:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    const cached=this.cache.get(key);
    if(cached&&cached.expiresAt>this.now()+1000)return Promise.resolve(cached);
    if(this.active?.key===key)return this.active.promise;
    this.cancel();
    const controller=new AbortController();
    const promise=Promise.resolve().then(()=>fetchQuote(controller.signal)).then(quote=>{
      if(controller.signal.aborted||!Number.isSafeInteger(quote.expiresAt)||quote.expiresAt<=this.now()+1000)
        throw Error("Pricing expired. Please try again.");
      this.cache.set(key,quote);
      if(this.cache.size>8)this.cache.delete(this.cache.keys().next().value!);
      return quote;
    }).finally(()=>{if(this.active?.controller===controller)this.active=null;});
    this.active={key,controller,promise};
    return promise;
  }
}
