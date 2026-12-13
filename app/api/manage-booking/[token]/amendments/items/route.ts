import { assertLegacyBookingChange } from "@/lib/rentalBookingPresentation";
import { NextResponse } from "next/server";
import { resolveBookingManageToken } from "@/lib/bookingManage/tokens";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { loadPublicBookingData } from "@/app/book/[businessSlug]/loadPublicBookingData";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params,
    access = await resolveBookingManageToken(token),
    db = getSupabaseAdmin();
  if (!access || !db)
    return NextResponse.json({ error: "Link unavailable" }, { status: 404 });
  try {
    await assertLegacyBookingChange(db, access.business_id, access.booking_id);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Booking changes are unavailable.",
      },
      { status: 409 },
    );
  }
  const { data: booking } = await db
    .from("bookings")
    .select(
      "status,rental_starts_at,rental_ends_at,event_start_time,event_end_time",
    )
    .eq("id", access.booking_id)
    .eq("business_id", access.business_id)
    .maybeSingle();
  const [{ data: settings }, { data: setupSettings }] = await Promise.all([
    db
    .from("booking_settings")
    .select("public_slug")
    .eq("business_id", access.business_id)
    .maybeSingle(),
    db.from("rental_setup_service_settings").select("enabled,minimum_charge_cents,prices_by_category,product_overrides").eq("business_id", access.business_id).maybeSingle(),
  ]);
  if (
    !booking ||
    !["pending_payment", "paid", "confirmed"].includes(booking.status)
  )
    return NextResponse.json(
      { error: "This booking cannot be amended." },
      { status: 409 },
    );
  const slug = settings?.public_slug;
  if (!slug)
    return NextResponse.json(
      { error: "Rental items are unavailable." },
      { status: 503 },
    );
  const publicData = await loadPublicBookingData(slug);
  if (!publicData)
    return NextResponse.json(
      { error: "Rental items are unavailable." },
      { status: 503 },
    );
  const url = new URL(request.url),
    start = String(booking.event_start_time).slice(0, 5),
    end = String(booking.event_end_time).slice(0, 5),
    date = new Intl.DateTimeFormat("en-CA", {
      timeZone: publicData.settings.timezone ?? "America/Phoenix",
    }).format(new Date(booking.rental_starts_at)),
    endDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: publicData.settings.timezone ?? "America/Phoenix",
    }).format(new Date(booking.rental_ends_at));
  const availability = await fetch(
    `${url.origin}/api/public-booking/${encodeURIComponent(slug)}/rental-availability?date=${date}&endDate=${endDate}&start=${start}&end=${end}`,
    { cache: "no-store" },
  )
    .then(async (response) => (response.ok ? response.json() : null))
    .catch(() => null);
  if (!availability?.availability)
    return NextResponse.json(
      { error: "Availability is temporarily unavailable." },
      { status: 503 },
    );
  const setup=setupSettings?.enabled?{enabled:true,minimumChargeCents:Number(setupSettings.minimum_charge_cents??0),pricesByCategory:setupSettings.prices_by_category??{},productOverrides:setupSettings.product_overrides??{}}:null;
  return NextResponse.json(
    {
      items: (publicData.rentalInventory ?? [])
        .filter(
          (item: any) => Number(availability.availability[item.id] ?? 0) > 0,
        )
        .map((item: any) => ({
          ...item,
          setup:(setup?(()=>{const hasOverride=Object.hasOwn(setup.productOverrides,item.id);const raw=hasOverride?setup.productOverrides[item.id]:setup.pricesByCategory[String(item.category??"")];const eligible=raw!==undefined;return {eligible,unitRateCents:eligible?Math.max(0,Number(raw??0)):0,complimentary:eligible&&Number(raw??0)===0,minimumChargeCents:eligible?setup.minimumChargeCents:0};})():{eligible:false,unitRateCents:0,complimentary:false,minimumChargeCents:0}),
          availableQuantity: Number(availability.availability[item.id]),
        })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
