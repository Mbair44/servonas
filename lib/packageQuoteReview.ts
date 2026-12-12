/** Gate the first read-only package quote request on a valid estimate, then
 * require the authoritative deposit for every later booking submission. */
export function packageQuoteAmountsReady(input: {
  requestAuthoritativeQuote: boolean;
  previewAvailable: boolean;
  totalCents: number;
  depositCents: number;
}) {
  if (!Number.isSafeInteger(input.totalCents)) return false;
  if (input.requestAuthoritativeQuote) return input.previewAvailable;
  return Number.isSafeInteger(input.depositCents);
}
