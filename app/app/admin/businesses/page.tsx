import Link from "next/link";
import {AccessDirectory} from "@/components/platform-access/AccessDirectory";
import type {AccessRow} from "@/components/platform-access/types";
import { requirePlatformAdminSession } from "@/lib/adminBusinessSetup";

export const dynamic = "force-dynamic";

export default async function AdminBusinessesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const q = await searchParams;
  const { supabase } = await requirePlatformAdminSession();
  const query=(q.q??"").slice(0,120),filter=q.filter??"",offset=Math.max(0,Math.min(100000,Number(q.offset)||0));
  const {data:directory,error:directoryError}=await supabase.rpc("platform_admin_access_directory",{p_query:query,p_filter:filter,p_limit:100,p_offset:offset});
  if(directoryError)throw new Error("Customer directory could not be loaded.");
  return <main className="platform-admin-dashboard"><header><div><span className="sv-kicker">Servonas administration</span><h1>Businesses</h1><p>Manage customer access and onboarding.</p></div><Link className="sv-button" href="/app/admin/businesses/new">+ Create Business</Link></header>
    {q.error&&<div className="workspace-notice error">{q.error}</div>}{q.success&&<div className="workspace-notice success">{q.success}</div>}
    <AccessDirectory rows={(directory??[]) as AccessRow[]} query={query} filter={filter} offset={offset}/></main>;
}
