export const authorizationReminderRules=[
 {id:"after_24_hours",label:"24 hours after the request"},
 {id:"day_before_delivery",label:"Day before delivery"},
 {id:"day_of_delivery",label:"Day of delivery"},
 {id:"after_rental",label:"After rental completion"}
] as const;
export type AuthorizationReminderRule=typeof authorizationReminderRules[number]["id"];

/** A draft never enables delivery. Reject unknown form values. */
export function parseAuthorizationReminderDraft(values:FormDataEntryValue[]):AuthorizationReminderRule[]{
 if(values.some(v=>typeof v!=="string"||!authorizationReminderRules.some(rule=>rule.id===v)))
  throw new Error("Invalid reminder selection.");
 const selected=new Set(values);
 return authorizationReminderRules.filter(rule=>selected.has(rule.id)).map(rule=>rule.id);
}
