import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { resolveBookingManageToken } from "@/lib/bookingManage/tokens";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { previewBookingItemAmendment } from "@/lib/bookingManage/amendmentPreview";
import { stageBookingItemAmendment } from "@/lib/bookingManage/stagedAmendments";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params,
    access = await resolveBookingManageToken(token),
    db = getSupabaseAdmin(),
    body = await request.json().catch(() => null);
  if (!access || !db)
    return NextResponse.json({ error: "Link unavailable" }, { status: 404 });
  try {
    if (Array.isArray(body?.setupProductIds))
      throw new Error(
        "Setup amendments require financial reconciliation and customer acceptance before commit.",
      );
    const preview = await previewBookingItemAmendment(db, {
        businessId: access.business_id,
        bookingId: access.booking_id,
        items: Array.isArray(body?.items) ? body.items : [],
      }),
      base = new URL(request.url).origin,
      result = await stageBookingItemAmendment(db, {
        businessId: access.business_id,
        bookingId: access.booking_id,
        items: preview.requestedItems,
        pricingSnapshot: preview.pricingSnapshot,
        oldTotals: preview.oldTotals,
        newTotals: preview.newTotals,
        depositPercent: preview.depositPercent,
        amountPaidCents: Number(preview.booking.amount_paid_cents ?? 0),
        idempotencyKey:
          typeof body?.idempotencyKey === "string"
            ? body.idempotencyKey
            : randomUUID(),
        expiresAt: new Date(Date.now() + 30 * 60_000),
        successUrl: `${base}/manage-booking/${token}?amendment=processing`,
        cancelUrl: `${base}/manage-booking/${token}?amendment=cancelled`,
      });
    return NextResponse.json({
      ...result,
      requiredPaymentCents: preview.requiredPaymentCents,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unable to start this booking change.";
    const missing = /function|rpc|does not exist/i.test(message);
    return NextResponse.json(
      {
        error: missing
          ? "Booking amendments are not deployed yet. Please contact the business."
          : message,
        code: missing ? "amendment_rpc_missing" : undefined,
      },
      { status: 409 },
    );
  }
}
