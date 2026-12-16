import {createHash,createHmac,timingSafeEqual} from "node:crypto";

export const CHECKOUT_QUOTE_LIFETIME_MS=30*60_000;

// Only stable financial and authorization fields belong in the fingerprint.
export function checkoutQuoteFingerprint(value:unknown):string {
  const canonical=(part:unknown):unknown=>Array.isArray(part)?part.map(canonical):
    part&&typeof part==="object"?Object.fromEntries(Object.entries(part).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):part;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

// Ignore request identity and quote expiry when comparing customer authorization.
export function mixedConsentTermsKey(quote:Record<string,unknown>):string {
  const snapshot=quote.snapshot as Record<string,unknown>|undefined;
  const lines=Array.isArray(snapshot?.lines)?snapshot.lines.map((line:Record<string,unknown>)=>({
    id:line.id,amountCents:line.amountCents,taxCents:line.taxCents,taxable:line.taxable,
    taxCode:line.taxCode,discountCents:line.discountCents,discountEligible:line.discountEligible,
  })):[];
  return checkoutQuoteFingerprint({schedule:quote.schedule,seasonalOffer:quote.seasonalOffer,
    paymentMode:quote.paymentMode,lines:quote.lines,setupService:quote.setupService,discount:quote.discount,
    amounts:[quote.subtotalCents,quote.discountCents,quote.deliveryFeeCents,quote.taxCents,quote.totalCents,quote.depositCents,quote.remainingBalanceCents],
    settings:snapshot?.settings,taxLines:lines,displayMode:quote.displayMode});
}

export function issueCheckoutQuoteToken(secret:string,fingerprint:string,now=Date.now()){
  if(Buffer.byteLength(secret)<32)throw Error("Checkout pricing is temporarily unavailable.");
  const expiresAt=now+CHECKOUT_QUOTE_LIFETIME_MS;
  const signature=createHmac("sha256",secret).update(`checkout-quote-v1:${expiresAt}:${fingerprint}`).digest("base64url");
  return {quoteToken:`v1.${expiresAt}.${signature}`,expiresAt};
}

export function verifyCheckoutQuoteToken(secret:string,fingerprint:string,token:unknown,now=Date.now()){
  if(Buffer.byteLength(secret)<32||typeof token!=="string")return false;
  const match=/^v1\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if(!match)return false;
  const expiresAt=Number(match[1]);
  if(expiresAt<=now||expiresAt>now+CHECKOUT_QUOTE_LIFETIME_MS)return false;
  const expected=createHmac("sha256",secret).update(`checkout-quote-v1:${expiresAt}:${fingerprint}`).digest("base64url");
  return timingSafeEqual(Buffer.from(match[2]),Buffer.from(expected));
}
