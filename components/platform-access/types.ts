export type AccessRow = {
 id:string;name:string;slug:string;createdAt:string;owner:string;email:string|null;designation:string|null;
 access:{plan:string|null;suspended:boolean;complimentary:boolean;grant_ends_at:string|null;overrides:Record<string,boolean>};
 version:number;control:{grant_plan?:string|null;grant_ends_at?:string|null;capability_overrides?:Record<string,boolean>};
 purchasedPlan:string|null;subscriptionStatus:string|null;trialEndsAt:string|null;renewalAt:string|null;
 stripeCustomer:string|null;stripeSubscription:string|null;contractedMonthlyCents:number|null;observedCollectedCents:number;
 stripeConnectReady:boolean;communicationsEnabled:boolean;communicationsReady:boolean;manualUsed:number;
 underlyingPlan:string|null;cancelAtPeriodEnd:boolean|null;
};
export type AccessHistory = {
 administration:{id:number;action:string;reason:string;actor_id:string;occurred_at:string;previous_state:unknown;new_state:unknown}[];
 entitlements:{event_type:string;entitlement_key:string;status:string;occurred_at:string}[];
 collections:{stripe_invoice_id:string;amount_cents:number;currency:string;paid_at:string}[];
};
export const overrideKeys=["timekeeping","advanced_team_permissions","advanced_reporting","advanced_marketing_analytics"] as const;
export const label=(s:string|null|undefined)=>s?s.replaceAll("_"," ").replace(/^./,x=>x.toUpperCase()):"None";
export const money=(n:number|null)=>n===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
export const date=(s:string|null|undefined)=>s?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(s)):"—";
