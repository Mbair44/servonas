import {NextResponse} from "next/server";
import {requireWorkspace,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {financialNotificationFilter} from "@/lib/financial/notificationVisibility";
import {syncGoogleBusinessReviewNotifications} from "@/lib/businessNotifications";

export async function GET(_:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;const workspace=await requireWorkspace(businessSlug,{suppressPlatformAdminAudit:true});
 const {supabase,business}=workspace;const financialAccess=await resolveWorkspaceFinancialAccess(workspace);
 await syncGoogleBusinessReviewNotifications({businessId:business.id,businessSlug}).catch(error=>console.warn("Notification review sync skipped",{businessId:business.id,message:error instanceof Error?error.message:"unknown"}));
 const [{data:notifications},{data:unreadRows,count}]=await Promise.all([
  supabase.from("business_notifications").select("id,type,category,title,body,status,priority,action_label,action_url,metadata,created_at").eq("business_id",business.id).not("status","in","(resolved,dismissed)").order("created_at",{ascending:false}).limit(financialAccess?5:50),
  supabase.from("business_notifications").select("id,type,category",{count:"exact",head:financialAccess}).eq("business_id",business.id).eq("status","unread"),
 ]);
 return NextResponse.json({notifications:financialNotificationFilter(notifications??[],financialAccess).slice(0,5),unread:financialAccess?count??0:financialNotificationFilter(unreadRows??[],false).length},{headers:{"Cache-Control":"no-store"}});
}
