// Operator-only diagnostic. Reads booking data and creates a Stripe Tax
// calculation through the canonical preview. Never proposes or commits.
import { getSupabaseAdmin } from "../lib/supabaseAdmin.ts";
import { previewPreservedPackageAmendment } from "../lib/bookingManage/packageAmendmentPreview.ts";

async function main() {
  const required=["STRIPE_SECRET_KEY","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"];
  const missing=required.filter(name=>!process.env[name]);
  if(missing.length){
    console.error(JSON.stringify({error:"Trusted runtime credentials are unavailable.",missing,providerContacted:false}));
    process.exitCode=1;
    return;
  }
  if (!process.argv.includes("--authorize-live-tax-calculation")) {
    throw new Error("Explicit live tax calculation acknowledgement required.");
  }
  if (!/^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "")) {
    throw new Error("A live Stripe credential is unavailable in this runtime.");
  }
  if (new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://invalid.example").hostname !==
      "epmnvizlyhftbqoomiql.supabase.co") {
    throw new Error("The approved production database endpoint is required.");
  }
  const db = getSupabaseAdmin();
  if (!db) throw new Error("Production database credentials are unavailable.");
  const businessId = "cb25acc0-3623-4c06-9041-89a88f4ad6ed";
  const bookingId = "39501b97-b4ab-44be-a1ea-db94c51b0a9d";
  const { data: booking, error } = await db.from("bookings")
    .select("id, status, tax_snapshot, business_id").eq("business_id", businessId)
    .eq("id", bookingId).maybeSingle();
  if (error || !booking || booking.status !== "confirmed" ||
      booking.tax_snapshot?.settings?.calculationMethod !== "automatic" ||
      booking.tax_snapshot?.settings?.taxEnabled !== true || booking.tax_snapshot?.customerExempt) {
    throw new Error("Automatic tax or booking eligibility could not be verified.");
  }
  const {data: account, error: accountError} = await db.from("business_payment_accounts")
    .select("provider_account_id").eq("business_id", businessId).eq("provider", "stripe").maybeSingle();
  if (accountError || account?.provider_account_id !== "acct_1U1bNhF1apbWeAN2") {
    throw new Error("The approved connected account could not be verified.");
  }
  const quote = await previewPreservedPackageAmendment(db, {
    businessId, bookingId,
    additions: [
      { inventoryItemId: "d1e772d6-3b40-4368-b4bd-b9920759cb07", quantity: 1 },
      { inventoryItemId: "866d8bfd-9b75-45d4-83e8-73979c154ed4", quantity: 4 },
    ],
    authorizedDiscountBasisPoints: 3000,
    authorizationReference: "Owner-approved 30% extension for booking 182",
  });
  const metadata = quote.taxSnapshot.providerMetadata as { connectedAccountId?: string } | null;
  if (!quote.taxSnapshot.calculationId?.startsWith("taxcalc_") ||
      !metadata?.connectedAccountId ||
      metadata.connectedAccountId !== quote.taxEvidence.connectedAccountId) {
    throw new Error("A connected-account Stripe Tax calculation was not verified.");
  }
  console.log(JSON.stringify({
    bookingId, baseRevision: quote.baseRevision, original: quote.original,
    revised: quote.revised, plan: quote.plan,
    taxCalculationId: quote.taxSnapshot.calculationId,
    connectedAccountVerified: true,
    taxLines: quote.deltaTaxLines.map(({amountCents, taxCents}) => ({amountCents, taxCents})),
    requiresCommitRevalidation: true,
  }, null, 2));
}

main().catch((error: unknown) => {
  const e = error as { type?: string; code?: string; statusCode?: number; requestId?: string };
  // Provider messages may contain customer data. Inspect Stripe Workbench by
  // request ID in an authorized environment for detailed diagnostics.
  console.error(JSON.stringify({
    error: "Live preview unavailable; no amendment was submitted.",
    type: e?.type ?? "PreviewError", code: e?.code ?? null, statusCode: e?.statusCode ?? null,
    requestId: e?.requestId ?? null,
  }));
  process.exitCode = 1;
});
