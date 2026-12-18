export function verifiedWebsiteBinding<T extends {status:string;domain_status:string}>(rows:T[]|null|undefined):T|null {
 if(!rows||rows.length!==1)return null;
 return rows[0].status==="published"&&rows[0].domain_status==="connected"?rows[0]:null;
}
