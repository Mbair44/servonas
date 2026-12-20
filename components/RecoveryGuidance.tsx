import Link from "next/link";
import {recoveryMessages,helpPath,type HelpTopic} from "@/lib/onboardingSupport/help";
export function RecoveryGuidance({kind,topic,slug,action,actionLabel}:{kind:keyof typeof recoveryMessages;topic:HelpTopic;slug?:string;action?:string;actionLabel?:string}){
 return <aside className="recovery-guidance" role="status"><strong>What to do next</strong><p>{recoveryMessages[kind]}</p>
  {action&&actionLabel&&<Link href={action}>{actionLabel}</Link>} <Link href={helpPath(topic,slug)}>Read help and support options</Link>
 </aside>;
}
