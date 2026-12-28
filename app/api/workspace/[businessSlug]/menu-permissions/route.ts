import {NextResponse} from "next/server";
import {requireWorkspace,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
export async function GET(_:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,context=await requireWorkspace(businessSlug,{suppressPlatformAdminAudit:true});
 return NextResponse.json({financial:await resolveWorkspaceFinancialAccess(context),members:canManageBusiness(context.role)},{headers:{"Cache-Control":"no-store"}});
}
