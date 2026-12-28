export type FinancialAccessDecision={slug:string;path:string;allowed:boolean};

// A cached route may only render financial content for its verified workspace and path.
export function canRenderFinancialRoute(
 serverFinancial:boolean,decision:FinancialAccessDecision|null,slug:string,path:string,
){
 return !serverFinancial || Boolean(decision?.slug===slug&&decision.path===path&&decision.allowed);
}
