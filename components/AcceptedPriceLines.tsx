import type {acceptedPricePresentation} from "@/lib/bookingManage/acceptedPricePresentation";
import type {RentalDocumentLine} from "@/lib/rentalBookingPresentation";
import {rentalLineDescription} from "@/lib/rentalBookingPresentation";
import {publicMoney as money} from "@/lib/publicBookingNumbers";

type Presentation=NonNullable<ReturnType<typeof acceptedPricePresentation>>;
export function AcceptedPriceLines({presentation,sourceLines}:{presentation:Presentation;sourceLines:RentalDocumentLine[]}){
 return <div className="manage-booking-items">{presentation.lines.map(line=>{
  const source=sourceLines.find(x=>x.id===line.id);
  return <div key={line.id}><span><strong>{line.name}</strong>
   {line.discount>0&&<small>Discount {money(line.discount)}</small>}
   {source?.components.length? <details><summary>Included equipment</summary><small>{rentalLineDescription(source)}</small></details>:null}
  </span><span>Qty {line.quantity}
   {line.originalUnit!==null&&<small>Original {money(line.originalUnit)} each</small>}
   {line.discountedUnit!==null&&<small>Discounted {money(line.discountedUnit)} each</small>}
  </span><span><small>Original {money(line.gross)}</small><b>{money(line.net)}</b></span></div>;
 })}</div>;
}
