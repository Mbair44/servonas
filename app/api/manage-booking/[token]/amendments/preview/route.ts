import { NextResponse } from "next/server";
import { resolveBookingManageToken } from "@/lib/bookingManage/tokens";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { previewBookingItemAmendment } from "@/lib/bookingManage/amendmentPreview";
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
    return NextResponse.json(
      await previewBookingItemAmendment(db, {
        businessId: access.business_id,
        bookingId: access.booking_id,
        items: Array.isArray(body?.items) ? body.items : [],
        setupProductIds: Array.isArray(body?.setupProductIds)
          ? body.setupProductIds.filter((id: any) => typeof id === "string")
          : undefined,
      }),
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to review this change.",
      },
      { status: 409 },
    );
  }
}
