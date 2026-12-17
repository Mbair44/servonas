export type PersonalBookingSettingsInput={receiveNewBookings?:boolean;privacyMode?:boolean};
export function parsePersonalBookingSettings(input:unknown):PersonalBookingSettingsInput|null{
 if(!input||typeof input!=="object"||Array.isArray(input))return null;
 const v=input as Record<string,unknown>;
 if(Object.keys(v).some(k=>!["receiveNewBookings","privacyMode"].includes(k))||
  (v.receiveNewBookings!==undefined&&typeof v.receiveNewBookings!=="boolean")||
  (v.privacyMode!==undefined&&typeof v.privacyMode!=="boolean")||
  (v.receiveNewBookings===undefined&&v.privacyMode===undefined))return null;
 return v as PersonalBookingSettingsInput;
}
export function personalBookingSettingsRpc(businessId:string,userId:string,input:PersonalBookingSettingsInput){
 return {p_business:businessId,p_user:userId,p_receive:input.receiveNewBookings??null,p_privacy:input.privacyMode??null,p_manager:null};
}
