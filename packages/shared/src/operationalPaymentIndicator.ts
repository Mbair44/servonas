/** Employee presentation of the server's reconciled operational payment state. */
export function operationalPaymentIndicator(state: unknown): string {
  switch (state) {
    case "no_payment_required": return "No payment required";
    case "fully_paid": return "Payment confirmed";
    case "payment_required_before_delivery": return "Payment required before delivery";
    default: return "Contact office before completing delivery";
  }
}

/** Keep the existing mobile contract while withholding ordinary financial states. */
export function employeeOperationalPaymentState(state: string): string {
  return state === "no_payment_required" || state === "fully_paid" ||
    state === "payment_required_before_delivery" ? state : "office_attention_required";
}
