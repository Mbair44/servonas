import {notFound} from "next/navigation";
import Link from "next/link";
import {randomUUID} from "node:crypto";
import {helpArticles,isHelpTopic,helpPath,helpDestinations} from "@/lib/onboardingSupport/help";
import {requireWorkspace,resolveWorkspaceFinancialAccess} from "@/lib/workspace";
export const dynamic="force-dynamic";
export default async function Help({params,searchParams}:{params:Promise<{topic:string}>;searchParams:Promise<{workspace?:string}>}){
 const {topic}=await params;if(!isHelpTopic(topic))notFound();
 const {workspace}=await searchParams;
 let reference:string|undefined,financial=true,members=true;
 if(workspace&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(workspace)){
  const context=await requireWorkspace(workspace,{suppressPlatformAdminAudit:true});reference=context.business.id;financial=await resolveWorkspaceFinancialAccess(context);members=["owner","admin","platform_admin"].includes(context.role);
 }
 const correlation=randomUUID(),article=helpArticles[topic],destination=helpDestinations[topic];
 const body=["Feature: "+topic,"Reference: "+correlation,...(reference?["Workspace: "+reference]:[]),"Time: "+new Date().toISOString(),"Describe the issue (omit customer or payment information): "].join("\n");
 return <main className="setup-shell"><section className="setup-card"><p>Servonas help</p><h1>{article.title}</h1>
  <ol>{article.steps.map(s=><li key={s}>{s}</li>)}</ol>
  {reference&&workspace&&destination&&(financial||!["billing","tax","payments","fees","subscription"].includes(topic))&&(members||topic!=="employees")&&<Link className="sv-button" href={"/app/"+encodeURIComponent(workspace)+destination.path}>{destination.label}</Link>}
  {!reference&&(destination||topic==="registration"||topic==="google")&&<Link href="/login">Sign in to open your workspace</Link>}
  {topic==="registration"&&<p><Link href="/signup">Return to registration</Link></p>}
  <h2>Need more help?</h2><p>Reference: {correlation}</p><p>Only the information shown in the email draft is included. Add details you choose to share.</p>
  <a href={"mailto:help@servonas.com?subject="+encodeURIComponent("Servonas help: "+article.title)+"&body="+encodeURIComponent(body)}>Prepare support email</a>
  <h2>Related help</h2><ul>{Object.entries(helpArticles).filter(([key])=>key!==topic&&(financial||!["billing","tax","payments","fees","subscription"].includes(key))&&(members||key!=="employees")).map(([key,value])=><li key={key}><Link href={helpPath(key as keyof typeof helpArticles,workspace)}>{value.title}</Link></li>)}</ul>
 </section></main>;
}
