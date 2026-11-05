import {permanentRedirect} from "next/navigation";
export const dynamic="force-dynamic";
export default async function LegacyDomainSmartUpsellPage({params}:{params:Promise<{domain:string;token:string}>}){const {token}=await params;permanentRedirect(`/offer/${encodeURIComponent(token)}`);}
