export const setupGoals=[
 {id:"inventory",label:"Manage rental inventory",path:"/rental-inventory",need:"Add rental items and quantities when you are ready."},
 {id:"bookings",label:"Manage bookings and customers",path:"/assisted-booking",need:"Add inventory and customer details to create a manual rental booking."},
 {id:"website",label:"Build a website",path:"/website",need:"Review your website content before publishing."},
 {id:"online_bookings",label:"Accept online bookings",path:"/booking",need:"Review availability, booking rules and required terms before enabling online bookings."},
 {id:"payments",label:"Accept credit card payments",path:"/settings/billing#payments",need:"Connect and verify a payment account when you choose to accept payments."},
 {id:"employees",label:"Manage employees",path:"/team",need:"Invite team members and assign appropriate access."},
 {id:"communications",label:"Automate customer communications",path:"/settings/communications",need:"Review communication consent and notification settings before enabling messages."},
] as const;
export type SetupGoal=typeof setupGoals[number]["id"];
export type SetupProgress={goals:SetupGoal[]; choice_made:boolean; task_states:Partial<Record<SetupGoal,"opened"|"deferred">>; version:number};
export function validGoals(value:unknown):value is SetupGoal[]{
 return Array.isArray(value)&&value.length<=setupGoals.length&&new Set(value).size===value.length&&value.every(v=>setupGoals.some(g=>g.id===v));
}
export function goalDestination(slug:string,id:SetupGoal){
 const goal=setupGoals.find(g=>g.id===id)!;
 return `/app/${encodeURIComponent(slug)}${goal.path}`;
}
