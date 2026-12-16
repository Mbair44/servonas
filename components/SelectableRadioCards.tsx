"use client";

import type {ReactNode} from "react";

type CardIcon="plug-zap"|"zap"|"help"|"user"|"minus";
type RadioCard={value:string;label:string;description:string;icon:CardIcon;price?:string};

function OptionIcon({name}:{name:CardIcon}){
 return <svg className="checkout-radio-card-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  {name==="plug-zap"?<><path d="M12 2v6M8 2v6M6 6v4a6 6 0 0 0 12 0V6z"/><path d="m13 14-3 4h3l-1 4 5-6h-4"/></>:name==="zap"?<path d="m13 2-8 12h7l-1 8 8-12h-7z"/>:name==="user"?<><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>:name==="minus"?<><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></>:<><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4.6 1.7c-1 1.2-2.1 1.7-2.1 3.3M12 17h.01"/></>}
 </svg>;
}

export function SelectableRadioCards({name,legend,options,value,onChange,children}:{name:string;legend:string;options:RadioCard[];value:string;onChange:(value:string)=>void;children?:ReactNode}){
 return <fieldset className="checkout-radio-group"><legend>{legend}</legend>{children}
  <div className="checkout-radio-cards">{options.map(option=><label key={option.value} className={`checkout-radio-card${value===option.value?" selected":""}`}>
   <input type="radio" name={name} value={option.value} checked={value===option.value} onChange={()=>onChange(option.value)}/>
   <OptionIcon name={option.icon}/><span className="checkout-radio-card-copy"><strong>{option.label}</strong><small>{option.description}</small>{option.price&&<span className="checkout-radio-card-price">{option.price}</span>}</span>
  </label>)}</div>
 </fieldset>;
}
