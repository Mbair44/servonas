"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
export default function WorkspaceError({reset}:{error:Error&{digest?:string};reset:()=>void}){
 const [reference,setReference]=useState("");
 useEffect(()=>setReference(crypto.randomUUID()),[]);
 return <main className="setup-shell"><section className="setup-card" role="alert"><h1>This page could not be loaded</h1>
 <p>Check your connection and try again. Changes that were successfully saved remain in your workspace. Check the latest saved state before repeating an action.</p>
 <button className="sv-button" onClick={reset}>Try again</button> <Link href="/help/recovery">View recovery help</Link>
 <p>Support reference: {reference}</p>
 <a href={"mailto:help@servonas.com?subject="+encodeURIComponent("Servonas page recovery")+"&body="+encodeURIComponent("Feature: workspace page\nReference: "+reference+"\nDescribe the issue without customer or payment information: ")}>Prepare support email</a>
 </section></main>;
}
