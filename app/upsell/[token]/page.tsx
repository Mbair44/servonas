import {permanentRedirect} from "next/navigation";
export const dynamic="force-dynamic";
export default async function LegacySmartUpsellPage({params}:{params:Promise<{token:string}>}){const {token}=await params;permanentRedirect(`/offer/${encodeURIComponent(token)}`);}
