export const setupTitles=["Tell us about your business","Make it yours","Add your rentals","Configure your operations","Launch your website"] as const;
export const timeZones=Intl.supportedValuesOf("timeZone");
const cityZones:Record<string,string>={
 "phoenix,az":"America/Phoenix","los angeles,ca":"America/Los_Angeles","san francisco,ca":"America/Los_Angeles",
 "new york,ny":"America/New_York","chicago,il":"America/Chicago","denver,co":"America/Denver",
 "seattle,wa":"America/Los_Angeles","atlanta,ga":"America/New_York"
};
export function suggestBusinessTimeZone(city:string,state:string){
 return cityZones[city.trim().toLowerCase()+","+state.trim().toLowerCase()]??null;
}
export function phase2cReadiness(input:{site:string|null;external:boolean;active:number;operations:boolean;tax:boolean;agreement:boolean;timezone:boolean;payment:string|null;deposit:number;stripe:boolean;bookingEnabled:boolean;deliveryEnabled:boolean}){
 const booking=input.bookingEnabled&&input.deliveryEnabled&&input.active>0&&input.operations&&input.tax&&input.agreement&&input.timezone&&
  (input.payment==="manual"&&input.deposit===0||input.payment==="stripe"&&(input.deposit===0||input.stripe));
 return {website:input.external?"external":input.site==="published"?"published":"draft",booking,online:booking&&input.stripe&&input.payment==="stripe"};
}
