import {randomUUID} from "node:crypto";

export type CheckoutStage =
  | "request_started" | "route_entered" | "quote_started" | "quote_completed"
  | "identity_verified" | "reservation_completed" | "payment_state_persisted"
  | "stripe_session_started" | "stripe_session_completed" | "response_sent"
  | "client_timeout" | "client_redirect" | "uncertain_outcome" | "failed";

export function checkoutAttemptId(value?: string|null){
  return value && /^[0-9a-f-]{36}$/i.test(value) ? value : randomUUID();
}

/** Diagnostics deliberately contain no customer fields, tokens, URLs, or secrets. */
export function logCheckoutStage(stage: CheckoutStage, details: {
  attemptId: string; businessId?: string|null; bookingId?: string|null;
  requestId?: string|null; outcome?: string|null; durationMs?: number|null;
  errorCode?: string|null;
}){
  console.info("checkout_pipeline", {stage, ...details});
}
