import {rentalLineDescription,type RentalDocumentLine} from "@/lib/rentalBookingPresentation";

const money=(amount:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(amount/100);

export function MixedBookingLines({lines}:{lines:RentalDocumentLine[]}){
 return <div className="manage-booking-items">{lines.map(line=><div key={line.id}>
  <span><strong>{line.name}</strong>{line.components.length>0&&<details><summary>Included equipment</summary><small>{rentalLineDescription(line)}</small></details>}</span>
  <span>{line.quantity} × {money(line.unitPriceCents)}</span><b>{money(line.totalCents)}</b>
 </div>)}</div>;
}
