export function publicRentalPriceFailureMessage(error:unknown){
 const message=error instanceof Error?error.message:"";
 if(/limited to one standard rental period/i.test(message))return "This rental is currently limited to one rental day. Choose one day or contact the business to ask about a multi-day option.";
 const maxDays=message.match(/limited to (\d+) rental days/i);
 if(maxDays)return `This rental is currently limited to ${maxDays[1]} rental day${maxDays[1]==="1"?"":"s"}. Choose a shorter rental period or contact the business.`;
 return "Price unavailable for these dates.";
}
