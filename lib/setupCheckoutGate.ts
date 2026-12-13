/** Server-only release gate. An optional tenant allow-list narrows activation. */
export function setupServiceCheckoutEnabledForBusiness(businessId?:string|null){
 if(process.env.SETUP_SERVICE_CHECKOUT_ENABLED!=="true")return false;
 const raw=process.env.SETUP_SERVICE_CHECKOUT_BUSINESS_IDS;
 if(!raw)return true;
 const allowed=raw.split(",").map(value=>value.trim()).filter(Boolean);
 return Boolean(businessId&&allowed.includes(businessId));
}

/** Phase 3B boundary. Disabled unless explicitly allow-listed; no production
 * value is introduced by this contract. Legacy order-level selection remains
 * authoritative while this gate is false. */
export function setupServicePerProductSelectionEnabledForBusiness(businessId?:string|null){
 if(process.env.SETUP_SERVICE_PER_PRODUCT_ENABLED!=="true")return false;
 const raw=process.env.SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS;
 if(!raw)return false;
 const allowed=raw.split(",").map(value=>value.trim()).filter(Boolean);
 return Boolean(businessId&&allowed.includes(businessId));
}
