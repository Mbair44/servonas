import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/workspace";
import { canManageFinancials } from "@/lib/access";

export async function GET(_request: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const { role } = await requireWorkspace(businessSlug);
  return NextResponse.json({ allowed: canManageFinancials(role) }, { headers: { "cache-control": "private, no-store" } });
}
