export function minimalRegistrationEnabled(){
 return process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED==="true";
}
export function validRegistrationName(value:unknown):value is string{
 return typeof value==="string" && value.trim().length>=2 && value.trim().length<=120 &&
  !/[\u0000-\u001f\u007f]/.test(value);
}
export function registrationName(value:unknown):string{
 return typeof value==="string" && validRegistrationName(value)?value.trim():"";
}
export const minimalSetupPath="/setup/start";
