import Link from "next/link";
import type {ReactNode} from "react";

export function MinimalRegistrationLayout({title,identity,children}:{title:string;identity:string;children:ReactNode}){
 return <main className="setup-shell"><section className="setup-card">
  <Link href="/" className="auth-logo"><img src="/servonas-logo.svg" alt="Servonas"/></Link>
  <div className="setup-kicker">Workspace setup</div>
  <h1>{title}</h1><p>{identity}</p>
  <ol className="setup-progress" aria-label="Registration progress">
   <li><span>✓</span> Account verified</li>
   <li aria-current="step"><span>2</span> Workspace</li>
  </ol>
  {children}
  <div className="setup-links"><Link href="/app">Workspaces</Link><Link href="/setup/account">Sign-in methods</Link></div>
 </section></main>;
}
