export const operationalPaymentStates = [
  "no_payment_required",
  "fully_paid",
  "outstanding_balance",
  "payment_required_before_delivery",
  "office_attention_required",
  "financial_state_unavailable",
] as const;

export type OperationalPaymentState = typeof operationalPaymentStates[number];

export type OperationalPaymentSummary = {
  version: 2;
  paymentState: OperationalPaymentState;
  collectionAuthorized: boolean;
  permittedMethods: string[];
  authorizedAmountCents: number | null;
  partialPaymentsAllowed: boolean;
  minimumPartialPaymentCents: number | null;
  reason: string | null;
};

export function unavailablePaymentSummary(reason = "financial_state_unavailable"): OperationalPaymentSummary {
  return {
    version: 2,
    paymentState: "financial_state_unavailable",
    collectionAuthorized: false,
    permittedMethods: [],
    authorizedAmountCents: null,
    partialPaymentsAllowed: false,
    minimumPartialPaymentCents: null,
    reason,
  };
}

export function normalizeOperationalPaymentSummary(value: unknown): OperationalPaymentSummary {
  if (!value || typeof value !== "object") return unavailablePaymentSummary("missing_summary");
  const row = value as Record<string, unknown>;
  const paymentState = operationalPaymentStates.includes(row.payment_state as OperationalPaymentState)
    ? row.payment_state as OperationalPaymentState
    : "financial_state_unavailable";
  return {
    version: 2,
    paymentState,
    collectionAuthorized: row.collection_authorized === true,
    permittedMethods: Array.isArray(row.permitted_methods) ? row.permitted_methods.filter((item): item is string => typeof item === "string") : [],
    authorizedAmountCents: typeof row.authorized_amount_cents === "number" ? row.authorized_amount_cents : row.authorized_amount_cents == null ? null : Number(row.authorized_amount_cents),
    partialPaymentsAllowed: row.partial_payments_allowed === true,
    minimumPartialPaymentCents: row.minimum_partial_payment_cents == null ? null : Number(row.minimum_partial_payment_cents),
    reason: typeof row.reason === "string" ? row.reason : null,
  };
}
