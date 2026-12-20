import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {BusinessDefaultsReview,type DefaultsSnapshot} from "@/components/BusinessDefaultsReview";
export const dynamic="force-dynamic";
export default async function Defaults({params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{supabase,business,role}=await requireWorkspace(businessSlug);
 if(role!=="owner"&&role!=="admin")notFound();
 const {data,error}=await supabase.rpc("get_business_defaults_review",{p_business:business.id});
 if(error||!data)notFound();
 return <main className="setup-shell"><BusinessDefaultsReview slug={business.slug} initial={data as DefaultsSnapshot}/></main>;
}
