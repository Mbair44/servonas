import {redirect} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
export default async function BundlesPage({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<{edit?:string}>}){const {businessSlug}=await params,q=await searchParams;await requireWorkspace(businessSlug);const query=new URLSearchParams({tab:"packages"});if(q.edit)query.set("package",q.edit);redirect(`/app/${encodeURIComponent(businessSlug)}/rental-inventory?${query}`);}
