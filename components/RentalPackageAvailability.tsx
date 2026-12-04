"use client";
import {useRef,useState} from "react";
import {previewRentalPackage} from "@/app/app/[businessSlug]/rental-inventory/packageAvailability";

export function RentalPackageAvailability({slug,rows}:{slug:string;rows:{id:string;quantity:number}[]}){
 const [start,setStart]=useState(""),[end,setEnd]=useState("");
 const [pending,setPending]=useState(false);
 const [result,setResult]=useState<Awaited<ReturnType<typeof previewRentalPackage>>>();
 const revision=useRef(0);
 const busy=useRef(false);
 function change(setValue:(value:string)=>void,value:string){
  revision.current++;
  setResult(undefined);
  setValue(value);
 }
 async function preview(){
  if(busy.current)return;
  busy.current=true;
  const request=revision.current;
  setPending(true);
  setResult(undefined);
  try{
   const response=await previewRentalPackage(slug,start,end,rows.map(row=>({inventoryItemId:row.id,quantity:row.quantity})));
   if(request===revision.current)setResult(response);
  }catch{
   if(request===revision.current)setResult({ok:false,error:"Package availability could not be checked."});
  }finally{
   busy.current=false;
   setPending(false);
  }
 }
 return <section>
  <h3>Availability preview</h3>
  <p>Times use the workspace timezone. Availability covers the full rental days selected. This preview uses the equipment shown here and does not reserve inventory.</p>
  <div className="inline-actions" style={{flexWrap:"wrap"}}>
   <label>Rental start<input type="datetime-local" value={start} onChange={event=>change(setStart,event.target.value)}/></label>
   <label>Rental end<input type="datetime-local" value={end} onChange={event=>change(setEnd,event.target.value)}/></label>
  </div>
  <button type="button" className="sv-button sv-secondary" disabled={pending||!rows.length||!start||!end} onClick={()=>void preview()}>{pending?"Checking availability…":"Preview availability"}</button>
  {result&&!result.ok&&<p role="alert">{result.error}</p>}
  {result?.ok&&<div role="status">
   <p>{start.replace("T"," ")} to {end.replace("T"," ")} ({result.timezone})</p>
   <p><strong>{result.available} complete packages available</strong> · {result.capacity} theoretical capacity</p>
   {result.reason?<p>{result.reason}</p>:<p>Limiting equipment: {result.limiting.join(", ")}</p>}
   <ul>{result.resources.map(row=><li key={row.inventoryItemId}>{row.name}: {row.required} per package · {row.available} available</li>)}</ul>
  </div>}
 </section>;
}
