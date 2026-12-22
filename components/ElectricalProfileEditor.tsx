import {savePublicAddonDescription} from "@/app/app/[businessSlug]/rental-inventory/publicDescriptionActions";
import {saveElectricalProfile,saveGeneratorProfile} from "@/app/app/[businessSlug]/rental-inventory/electricalActions";
export function ElectricalProfileEditor({slug,items,profiles,generators,generatorProfiles,catalog}:{slug:string;items:{id:string;name:string;power_outlets_required:number|null}[];profiles:any[];generators:{id:string;name:string}[];generatorProfiles:any[];catalog:{id:string;name:string;description:string|null;public_description:string|null}[]}){
 return <details className="workspace-panel"><summary>Electrical specifications</summary>
 <p>Leave unverified specifications blank. Device counts are per rental unit. Instructions are stored separately for customers and employees.</p>
 {items.map(item=>{const p=profiles.find(x=>x.inventory_item_id===item.id);return <form className="rental-inventory-form-grid" key={item.id} action={saveElectricalProfile.bind(null,slug,item.id)}>
 <h3>{item.name}</h3><label>Power state<select name="state" defaultValue={p?.state??(item.power_outlets_required==null?"unknown":item.power_outlets_required===0?"nonpowered":"powered")}>
 <option value="unknown">Unknown</option><option value="nonpowered">Confirmed nonpowered</option><option value="powered">Powered</option></select></label>
 <label>Devices (JSON array of kind, count, horsepower, voltage, amps, runningWatts, startingWatts, startingAmps)<textarea name="devices" defaultValue={JSON.stringify(p?.devices??[],null,2)}/><small>For a blower, enter its rated horsepower, for example {`{"kind":"blower","count":1,"horsepower":1.5}`}. Leave unknown sizes blank.</small></label>
 <label>Customer instructions<textarea name="customerInstructions" defaultValue={p?.customer_instructions??""}/></label>
 <label>Internal instructions<textarea name="internalInstructions" defaultValue={p?.internal_instructions??""}/></label>
 <button className="sv-button">Save electrical configuration</button></form>;})}
 {generators.map(g=>{const p=generatorProfiles.find(x=>x.catalog_id===g.id);return <form className="rental-inventory-form-grid" key={g.id} action={saveGeneratorProfile.bind(null,slug,g.id)}>
 <h3>{g.name}</h3><label>Physical rental inventory<select name="inventoryItemId" defaultValue={p?.inventory_item_id??""}><option value="">Not configured</option>{items.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label><label>Running watts<input name="runningWatts" type="number" min="1" defaultValue={p?.running_watts??""}/></label>
 <label>Surge watts<input name="surgeWatts" type="number" min="1" defaultValue={p?.surge_watts??""}/></label>
 <label>Voltage<input name="voltage" type="number" min="1" defaultValue={p?.voltage??""}/></label>
 <label>Circuits (JSON array of voltage, amps, outlets, surgeAmps)<textarea name="circuits" defaultValue={JSON.stringify(p?.circuits??[],null,2)}/></label>
 <button className="sv-button">Save generator specifications</button></form>;})}
 {catalog.map(c=><form key={c.id} action={savePublicAddonDescription.bind(null,slug,c.id)}>
 <label>Public description for {c.name}<textarea name="publicDescription" maxLength={1000} defaultValue={c.public_description??""}/></label>
 <label>Internal description for {c.name}<textarea name="internalDescription" maxLength={4000} defaultValue={c.description??""}/></label>
 <button className="sv-button">Save descriptions</button></form>)}
 </details>;
}
