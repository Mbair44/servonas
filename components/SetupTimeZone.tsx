"use client";
import {useState} from "react";
import {suggestBusinessTimeZone,timeZones} from "@/lib/phase2cSetup";
export function SetupTimeZone({city,state,timezone,confirmed}:{city:string;state:string;timezone:string|null;confirmed:boolean}){
 const [town,setTown]=useState(city),[region,setRegion]=useState(state),[zone,setZone]=useState(confirmed?timezone??"":"");
 const suggestion=suggestBusinessTimeZone(town,region);
 return <fieldset><legend>Business time zone</legend>
  <div className="setup-grid"><label>City<input name="city" value={town} onChange={e=>setTown(e.target.value)}/></label>
  <label>State<input name="region" maxLength={2} value={region} onChange={e=>setRegion(e.target.value)}/></label></div>
  {suggestion&&<button type="button" className="text-button" onClick={()=>setZone(suggestion)}>Use suggested {suggestion}</button>}
  <label>Confirm time zone<select name="timezone" value={zone} required onChange={e=>setZone(e.target.value)}>
   <option value="">Choose a time zone</option><option value="UTC">UTC</option>
   {timeZones.map(z=><option key={z} value={z}>{z.replaceAll("_"," ")}</option>)}
  </select></label>
  <small>For other locations or ambiguous regions, select your actual business time zone.</small>
 </fieldset>;
}
