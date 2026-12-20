import type {WebsiteDocument} from "./document";
export type Revision = {id:string;template:string;createdAt:string;actor:string;draftVersion:number};
export type PublicationState = {pointer:string|null;timezone:string;retentionTarget?:number|null;hasMore?:boolean;renderer?:"legacy"|"builder";activationAllowed?:boolean;publicUrl?:string|null;publishedDraftVersion?:number|null;revisions:Revision[]};
export type PublicationResult = {ok:true;state:PublicationState}|{ok:false;conflict?:boolean;message:string};
export function retentionCandidates<T extends {id:string}>(newestFirst:readonly T[],target:number,
 protectedIds:ReadonlySet<string>):T[] {
 if(!Number.isSafeInteger(target)||target<1)return [];
 return newestFirst.slice(target).filter(r=>!protectedIds.has(r.id));
}
// Publication never deletes candidates. Audit and media protection must be
// independently verified before any future cleanup implementation.
export function formatPublicationDate(date:string,timezone:string):string {
 try{return new Intl.DateTimeFormat("en-US",{timeZone:timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(date));}
 catch{return new Date(date).toISOString();}
}
