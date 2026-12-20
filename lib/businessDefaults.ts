export const supportedBusinessCountries={US:"USD"} as const;
export function validDefaultsInput(input:{timezone:string;days:number[];opens:string;closes:string;deposit:number;confirmDeposit:boolean}){
 if(!input||typeof input.timezone!=="string"||!Array.isArray(input.days)||typeof input.opens!=="string"||typeof input.closes!=="string")return false;
 const time=/^([01]\d|2[0-3]):[0-5]\d$/;
 let validZone=false;try{new Intl.DateTimeFormat("en-US",{timeZone:input.timezone});validZone=true;}catch{}
 return validZone&&input.days.length>=1&&input.days.length<=7&&new Set(input.days).size===input.days.length&&
  input.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6)&&time.test(input.opens)&&time.test(input.closes)&&input.opens<input.closes&&
  (!input.confirmDeposit||(Number.isFinite(input.deposit)&&input.deposit>=0&&input.deposit<=100&&Math.abs(Math.round(input.deposit*100)-input.deposit*100)<1e-8));
}
