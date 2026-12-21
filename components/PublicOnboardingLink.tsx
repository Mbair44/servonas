import Link from "next/link";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";
import {publicOnboardingDestination} from "@/lib/publicOnboarding";

export async function PublicOnboardingLink({className,location,primary=false}:{className?:string;location?:string;primary?:boolean}){
 const destination=publicOnboardingDestination(await isSecureFoundationPaused());
 return <Link className={className} href={destination.href} data-acquisition-primary-cta={primary?true:undefined} data-acquisition-location={location}>{destination.label}</Link>;
}
