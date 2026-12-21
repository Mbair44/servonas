/** Labels describe the permitted transition, while status badges retain state labels. */
export function rentalActionLabel(status:string, operation?:string):string {
  const subject=operation==="delivery"?"delivery":operation==="pickup"?"pickup":"job";
  switch(status){
    case "dispatched": return `Dispatch ${subject}`;
    case "en_route": return `Mark ${subject} en route`;
    case "arrived": return `Mark ${subject} arrived`;
    case "in_progress": return `Start ${subject}`;
    case "completed": return operation==="pickup"?"Complete pickup":operation==="delivery"?"Complete delivery":"Complete job";
    case "scheduled": return "Schedule job";
    case "confirmed": return "Confirm job";
    case "canceled": return "Cancel job";
    case "declined": return "Decline job";
    case "pending": return "Mark job pending";
    default: return "Review next action";
  }
}
