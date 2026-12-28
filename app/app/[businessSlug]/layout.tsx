import type {ReactNode} from "react";
import {WebsiteFirstWorkspaceNav} from "@/components/WebsiteFirstWorkspaceNav";
import {requireWorkspace,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
import {FinancialAccessBoundary} from "@/components/FinancialAccessBoundary";

export default async function WorkspaceLayout({children,params}:{children:ReactNode;params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const context=await requireWorkspace(businessSlug);
 const {supabase,business}=context;
 const financial=await resolveWorkspaceFinancialAccess(context);
 const {data:onboarding}=await supabase.from("business_website_onboarding_states").select("current_step").eq("business_id",business.id).maybeSingle();
 const focused=Boolean(onboarding&&onboarding.current_step!=="completed");
 const content=focused?<div className="website-first-layout"><WebsiteFirstWorkspaceNav slug={businessSlug} name={business.name}/><div className="website-first-layout-content">{children}</div></div>:children;
 return <FinancialAccessBoundary slug={businessSlug} serverFinancial={financial}>{content}</FinancialAccessBoundary>;
}
