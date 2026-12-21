import { NextResponse } from "next/server";
import { canManageBusiness } from "@/lib/access";
import { getAccessibleMetaAdAccounts } from "@/lib/metaAdsManagement";
import { requireWorkspaceCapability } from "@/lib/workspace";

export async function GET(_: Request, { params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const { business, role } = await requireWorkspaceCapability(businessSlug,"marketing_integrations");
  if (!canManageBusiness(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const accounts = await getAccessibleMetaAdAccounts({ businessId: business.id, businessSlug: business.slug });
  return NextResponse.json({ accounts });
}
