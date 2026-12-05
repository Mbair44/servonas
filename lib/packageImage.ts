/** Accept only canonical public URLs produced by the rental image uploader. */
export function packageImagePath(value: string, businessId: string, storageUrl: string | undefined) {
  if (typeof value !== "string" || !storageUrl) return null;
  const prefix = `${storageUrl.replace(/\/$/, "")}/storage/v1/object/public/inventory-images/`;
  if (!value.startsWith(prefix)) return null;
  const path = value.slice(prefix.length);
  const [owner, asset] = path.split("/");
  if (owner !== businessId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(asset ?? "")) return null;
  return path === `${owner}/${asset}/v1/display.webp` ? path : null;
}
