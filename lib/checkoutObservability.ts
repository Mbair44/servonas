import {randomUUID} from "node:crypto";

export type CheckoutStage =
  | "request_started" | "route_entered" | "quote_started" | "quote_completed"
  | "identity_verified" | "reservation_completed" | "payment_state_persisted"
  | "stripe_session_started" | "stripe_session_completed" | "response_sent"
  | "client_timeout" | "client_redirect" | "uncertain_outcome" | "failed";

export function checkoutAttemptId(value?: string|null){
  return value && /^[0-9a-f-]{36}$/i.test(value) ? value : randomUUID();
}

/** Return only provider-safe codes and statuses; never serialize raw SDK errors. */
export function safeCheckoutErrorCode(error:unknown):string{
 if(!error||typeof error!=="object")return "unknown";
 const value=error as Record<string,unknown>;
 if(typeof value.providerErrorCode==="string"&&/^[A-Za-z0-9_.-]{1,64}(?:_http_[0-9]{3})?$/.test(value.providerErrorCode))return value.providerErrorCode;
 const code=typeof value.code==="string"?value.code:typeof value.type==="string"?value.type:"";
 const status=typeof value.statusCode==="number"?value.statusCode:typeof value.status==="number"?value.status:null;
 const safeCode=/^[A-Za-z0-9_.-]{1,64}$/.test(code)?code:"unclassified";
 return status===null?safeCode:`${safeCode}_http_${status}`;
}

/** Diagnostics deliberately contain no customer fields, tokens, URLs, or secrets. */
export function logCheckoutStage(stage: CheckoutStage, details: {
  attemptId: string; businessId?: string|null; bookingId?: string|null;
  requestId?: string|null; outcome?: string|null; durationMs?: number|null;
  errorCode?: string|null; providerErrorCode?:string|null;
}){
  console.info("checkout_pipeline", {stage, ...details});
}
