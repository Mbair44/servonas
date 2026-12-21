export function payableHoursLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "Unavailable";
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function dashboardMoney(cents: number | null | undefined, currency: string | null | undefined): string {
  if (cents == null || !Number.isSafeInteger(cents) || cents < 0 || !currency) return "Unavailable";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100); }
  catch { return "Unavailable"; }
}

export function dashboardSingleColumn(width: number, fontScale: number): boolean {
  return width < 350 || fontScale > 1.3;
}

export function metricValueSize(value: string, availableWidth: number, fontScale: number, maximum: number): number {
  // Keep long amounts readable on narrow screens. Text may still wrap at extreme sizes.
  return Math.max(13, Math.min(maximum, Math.floor(availableWidth / (Math.max(1, value.length) * 0.64 * Math.max(1, fontScale)))));
}
