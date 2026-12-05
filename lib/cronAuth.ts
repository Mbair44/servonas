/**
 * Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` when CRON_SECRET is
 * configured for the deployment. The recovery allowlist is an independent,
 * fail-closed execution gate. Set it to one or more route names, or `*` only
 * when deliberately restoring normal cron operation.
 */
export const cronJobs=["dispatch","messages","customer-message-media","mobile-inbound-push","customer-message-media-cleanup","rental-image-cleanup","financial","google-ads-spend","meta-ads-spend","google-reviews","smart-upsells","platform-fee-reconciliation","recruiting-emails"] as const;
export type CronJob=typeof cronJobs[number]|"ad-spend-backfill"|"customer-imports";
export function isCronJobEnabled(job: CronJob) {
  const configured=(process.env.CRON_RECOVERY_ALLOWLIST??"").split(",").map(value=>value.trim()).filter(Boolean);
  if (!configured.length || (configured.includes("*") && configured.length!==1)) return false;
  if (configured.includes("*")) return true;
  return configured.every(value=>[...cronJobs,"ad-spend-backfill","customer-imports"].includes(value as CronJob)) && configured.includes(job);
}
export function isAuthorizedCronRequest(request: Pick<Request, "headers">,job: CronJob) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !secret.trim()) return false;
  return request.headers.get("authorization") === `Bearer ${secret}` && isCronJobEnabled(job);
}
