import Link from "next/link";
import {saveRentalDeliveryRule,manageRentalDeliveryRule} from "@/app/app/[businessSlug]/booking/actions";

type Rule={id:string;name:string;active:boolean;categories:string[];minimum_rental_subtotal_cents:number;delivery_fee_override_cents:number|null;zone_overrides?:Record<string,number|null>};
type Tier={upToMiles:number;feeCents:number};

export function RentalDeliveryRulesEditor({slug,rules,selectedId,canEdit,categories,tiers}:{
 slug:string;rules:Rule[];selectedId?:string;canEdit:boolean;categories:string[];tiers:Tier[];
}){
 const rule=rules.find(item=>item.id===selectedId);
 const path=`/app/${slug}/booking/delivery`;
 const allCategories=[...new Set([...categories,...(rule?.categories??[])])].sort();
 return <section className="workspace-panel">
  <h2>Rental Delivery Rules</h2>
  <p>Only one rental delivery rule can be active per business. Deactivate the current rule before activating another.</p>
  {rules.map(item=><div className="settings-drawer-form" key={item.id}>
   <p><strong>{item.name}</strong> · {item.active?"Active":"Inactive"} · Minimum ${(item.minimum_rental_subtotal_cents/100).toFixed(2)} · {item.categories?.join(", ")||"All categories"}</p>
   {canEdit&&<div>
    <Link href={`${path}?rule=${encodeURIComponent(item.id)}`}>Edit</Link>
    {item.active&&<form action={manageRentalDeliveryRule.bind(null,slug)}><input type="hidden" name="ruleId" value={item.id}/><button name="operation" value="deactivate">Deactivate</button></form>}
    <form action={manageRentalDeliveryRule.bind(null,slug)}><input type="hidden" name="ruleId" value={item.id}/>
     <label><input type="checkbox" name="confirmDelete" required/> Confirm deletion</label>
     <button name="operation" value="delete">Delete</button>
    </form>
   </div>}
  </div>)}
  {canEdit&&<form key={rule?.id??"new"} action={saveRentalDeliveryRule.bind(null,slug)} className="settings-drawer-form">
   <h3>{rule?"Edit rental delivery rule":"New rental delivery rule"}</h3>
   {rule&&<><input type="hidden" name="ruleId" value={rule.id}/><Link href={path}>Cancel editing</Link></>}
   <label>Rule name<input name="name" required defaultValue={rule?.name??"Furniture-only delivery"}/></label>
   <label>Minimum rental subtotal<input name="minimumRentalSubtotal" type="number" min="0" step="0.01" required defaultValue={(Number(rule?.minimum_rental_subtotal_cents??0)/100).toFixed(2)}/></label>
   <label>Base delivery fee<select name="deliveryFeeMode" defaultValue={rule?.delivery_fee_override_cents==null?"inherit":rule.delivery_fee_override_cents===0?"free":"custom"}>
    <option value="inherit">Inherit existing rate</option><option value="free">Free delivery</option><option value="custom">Custom</option>
   </select></label>
   <label>Custom base fee<input name="deliveryFeeOverride" type="number" min="0" step="0.01" defaultValue={rule?.delivery_fee_override_cents==null?"":rule.delivery_fee_override_cents/100}/></label>
   <fieldset><legend>Rental delivery zone pricing</legend>{tiers.map((tier,index)=>{
    const key=String(tier.upToMiles??index),saved=rule?.zone_overrides?.[key];
    return <label key={key}>Up to {key} miles · standard ${(Number(tier.feeCents??0)/100).toFixed(2)}
     <select name={`zoneOverride_${key}`} defaultValue={saved==null?"inherit":saved===0?"free":"custom"}>
      <option value="inherit">Inherit existing rate</option><option value="free">Free delivery</option><option value="custom">Custom</option>
     </select><input name={`zoneFee_${key}`} type="number" min="0" step="0.01" defaultValue={typeof saved==="number"?saved/100:""}/>
    </label>;
   })}</fieldset>
   <label className="settings-check"><input name="active" type="checkbox" defaultChecked={rule?.active??false}/>Active</label>
   <fieldset><legend>Applicable categories</legend>{allCategories.map(category=><label className="settings-check" key={category}>
    <input type="checkbox" name="category" value={category} defaultChecked={rule?.categories?.includes(category)??false}/>{category}
   </label>)}</fieldset>
   <button className="sv-button">Save rental delivery rule</button>
  </form>}
 </section>;
}
