"use client";
import {usePathname} from "next/navigation";
import {useEffect,useState} from "react";
import {TenantGoogleAdsTag} from "./TenantGoogleAdsTag";
import {isPlatformGoogleAdsPath} from "@/lib/googleTag";
import {isPublicAnalyticsConsentPath,isServonasAnalyticsHost} from "@/lib/publicAnalytics";

export function ConsentAwareGoogleTag(){
 const pathname=usePathname();
 const [mounted,setMounted]=useState(false);
 useEffect(()=>{setMounted(true);},[]);
 if(!mounted||!isServonasAnalyticsHost(location.hostname)||!isPublicAnalyticsConsentPath(location.pathname)||!isPlatformGoogleAdsPath(pathname??""))return null;
 return <TenantGoogleAdsTag tagId="AW-18340749438" scope="platform"/>;
}
