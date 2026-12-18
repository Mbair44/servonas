"use client";
import {useState} from "react";
export function SetupBrandPreview({name,primary,secondary,template,typography}:{name:string;primary:string;secondary:string;template:string;typography:string}){
 const [brand,setBrand]=useState(name),[first,setFirst]=useState(primary),[second,setSecond]=useState(secondary),[style,setStyle]=useState(template),[font,setFont]=useState(typography);
 return <>
  <label>Business name<input name="name" defaultValue={name} required maxLength={120} minLength={2} onChange={e=>setBrand(e.target.value)}/></label>
  <div className="setup-grid"><label>Primary color<input type="color" name="primary" value={first} onChange={e=>setFirst(e.target.value)}/></label>
   <label>Secondary color<input type="color" name="secondary" value={second} onChange={e=>setSecond(e.target.value)}/></label></div>
  <label>Website style<select name="template" value={style} onChange={e=>setStyle(e.target.value)}>
   <option value="modern">Modern</option><option value="traditional">Traditional</option><option value="bold">Bold</option>
  </select></label>
  <label>Typography<select name="typography" value={font} onChange={e=>setFont(e.target.value)}>
   <option value="sans">Clean sans serif</option><option value="serif">Classic serif</option>
  </select></label>
  <div className="setup-mini-preview" style={{borderColor:first,color:second,fontFamily:font==="serif"?"Georgia, serif":"system-ui, sans-serif"}}>
   <small>Website style preview</small><strong>{brand||"Your business"}</strong><span style={{background:first,color:"#fff"}}>Explore rentals</span>
  </div>
 </>
}
