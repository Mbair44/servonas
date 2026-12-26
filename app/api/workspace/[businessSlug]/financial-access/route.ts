import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/workspace";

export async function GET(_request: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const { supabase, business, isPlatformAdmin } = await requireWorkspace(businessSlug);
  const { data, error } = await supabase.rpc("financial_authorization", {p_business_id: business.id});
  return NextResponse.json({ allowed: isPlatformAdmin || (!error && data?.ordinary === true) }, { headers: { "cache-control": "private, no-store" } });
}
