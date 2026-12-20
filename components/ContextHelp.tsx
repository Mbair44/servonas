import Link from "next/link";
import {helpPath,helpArticles,type HelpTopic} from "@/lib/onboardingSupport/help";
export function ContextHelp({topic,slug}:{topic:HelpTopic;slug?:string}){
 return <p className="context-help"><Link href={helpPath(topic,slug)}>Help: {helpArticles[topic].title}</Link></p>;
}
