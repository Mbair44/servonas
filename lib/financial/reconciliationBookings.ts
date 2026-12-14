type QueryError = { code?: string | null };
type BookingQueryClient = { from: (table: string) => any };

export type ReconciliationBookingRow = Record<string, any> & {
  customers: Record<string, any> | null;
  jobs: Record<string, any> | null;
  booking_items: Record<string, any> | null;
  booking_bundle_selections: Record<string, any> | null;
};

const first = <T,>(value: T | T[] | null | undefined): T | null =>
  Array.isArray(value) ? value[0] ?? null : value ?? null;

/** Load reconciliation rows in bounded, tenant-scoped batches (never per booking). */
export async function loadReconciliationBookings(
  db: BookingQueryClient,
  businessId: string,
  from: string,
  through: string,
  logError: (query: string, error: QueryError) => void,
) {
  const bookingsResult = await db.from("bookings")
    .select("id,booking_number,status,total_cents,amount_paid_cents,balance_due_cents,stripe_payment_intent_id,stripe_checkout_session_id,balance_charge_scheduled_for,created_at,customer_id,job_id")
    .eq("business_id", businessId).gte("created_at", from).lt("created_at", through)
    .order("created_at", { ascending: false });
  if (bookingsResult.error) {
    logError("bookings", bookingsResult.error);
    return { data: null, error: true as const };
  }

  const bookings = bookingsResult.data ?? [];
  if (!bookings.length) return { data: [] as ReconciliationBookingRow[], error: false as const };

  const bookingIds = bookings.map((row: any) => row.id);
  const customerIds = [...new Set(bookings.map((row: any) => row.customer_id).filter(Boolean))];
  const jobIds = [...new Set(bookings.map((row: any) => row.job_id).filter(Boolean))];
  const [customersResult, jobsResult, itemsResult, bundlesResult] = await Promise.all([
    customerIds.length
      ? db.from("customers").select("id,first_name,last_name,company_name").eq("business_id", businessId).in("id", customerIds)
      : Promise.resolve({ data: [], error: null }),
    jobIds.length
      ? db.from("jobs").select("id,status,starts_at").eq("business_id", businessId).in("id", jobIds)
      : Promise.resolve({ data: [], error: null }),
    db.from("booking_items").select("booking_id,rental_date").in("booking_id", bookingIds),
    db.from("booking_bundle_selections").select("booking_id,bundle_snapshot").eq("business_id", businessId).in("booking_id", bookingIds),
  ]);
  const dependentResults = [customersResult, jobsResult, itemsResult, bundlesResult];
  const dependentNames = ["customers", "jobs", "booking_items", "booking_bundle_selections"];
  const failed = dependentResults.flatMap((result: any, index: number) => {
    if (!result.error) return [];
    logError(dependentNames[index], result.error);
    return [dependentNames[index]];
  });
  if (failed.length) return { data: null, error: true as const };

  const customers = new Map((customersResult.data ?? []).map((row: any) => [row.id, row]));
  const jobs = new Map((jobsResult.data ?? []).map((row: any) => [row.id, row]));
  const items = new Map<string, any[]>();
  for (const item of itemsResult.data ?? []) items.set(item.booking_id, [...(items.get(item.booking_id) ?? []), item]);
  const bundles = new Map((bundlesResult.data ?? []).map((row: any) => [row.booking_id, row]));

  return {
    data: bookings.map((booking: any) => ({
      ...booking,
      customers: first(customers.get(booking.customer_id)),
      jobs: first(jobs.get(booking.job_id)),
      booking_items: items.get(booking.id) ?? [],
      booking_bundle_selections: first(bundles.get(booking.id)),
    })) as ReconciliationBookingRow[],
    error: false as const,
  };
}
