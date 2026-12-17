"use client";
import {useState} from "react";

export function CheckoutQuantityAction({name,quantity,max,onChange,disabled=false}:{
 name:string;quantity:number;max:number;onChange:(quantity:number)=>void;disabled?:boolean;
}){
 const [entry,setEntry]=useState<string|null>(null);
 const limit=Math.max(0,Math.min(10000,Math.floor(max)));
 const change=(value:number)=>{
  if(!disabled&&Number.isSafeInteger(value)&&value>=0&&value<=limit&&value!==quantity)onChange(value);
 };
 if(!quantity)return <button type="button" className="button secondary checkout-option-action"
  aria-label={`Add ${name}`} disabled={disabled||limit<1} onClick={()=>change(1)}>Add</button>;
 return <div className="quantity-picker checkout-quantity-action" aria-label={`${name} quantity`}>
  <button type="button" aria-label={`Remove one ${name}`} disabled={disabled} onClick={()=>{setEntry(null);change(quantity-1);}}>−</button>
  <input type="number" inputMode="numeric" min={0} max={limit} step={1} value={entry??String(quantity)}
   aria-label={`${name} quantity`} disabled={disabled}
   onChange={event=>setEntry(event.target.value)}
   onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();}}}
   onBlur={()=>{if(entry!==null&&entry!=="")change(Number(entry));setEntry(null);}}/>
  <button type="button" aria-label={`Add one ${name}`} disabled={disabled||quantity>=limit} onClick={()=>{setEntry(null);change(quantity+1);}}>+</button>
 </div>;
}
