"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";

const marketingPaths=["/","/blog","/features","/industries","/pricing","/demo","/contact","/about","/privacy","/terms","/early-access","/party-rental-software","/bounce-house-rental-software","/inflatable-rental-software"];
export function AuthenticatedMarketingNav(){
 const path=usePathname()??"";
 if(!marketingPaths.includes(path)&&!path.startsWith("/vs/")&&!path.startsWith("/industries/")&&!path.startsWith("/blog/"))return null;
 return <><Link className="sv-brand" href="/" aria-label="Servonas home"><img src="/servonas-logo.svg" alt="Servonas"/></Link>
  <nav className="sv-navlinks launch-marketing-links" aria-label="Marketing navigation">
   <Link href="/features">Features</Link><Link href="/industries">Industries</Link><Link href="/pricing">Pricing</Link><Link href="/demo">Demo</Link><Link href="/blog">Blog</Link>
  </nav>
  <Link className="sv-button launch-dashboard-link" href="/app">Dashboard</Link>
  <details className="launch-mobile-nav"><summary>Explore</summary><nav aria-label="Mobile marketing navigation">
   <Link href="/features">Features</Link><Link href="/industries">Industries</Link><Link href="/pricing">Pricing</Link><Link href="/demo">Demo</Link><Link href="/blog">Blog</Link>
  </nav></details></>;
}
