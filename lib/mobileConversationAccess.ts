/** General customer conversations are restricted to authorized office members. */
export function canAccessCustomerMessaging(role:string):boolean {
 return ["owner","admin","manager"].includes(role);
}
