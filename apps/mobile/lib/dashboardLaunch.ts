import type {Workspace} from "@servonas/shared";
import type {Experience} from "./preferences";
import {canUseExperience,destinationRoute} from "./destinations";

/** Only the root selection screen may redirect, after notification and membership restoration. */
export function dashboardDestination(input:{
 path:string;section?:string;account:string|null;checkedAccount:string|null;
 phase:string;workspace:Workspace|null;experience:Experience|null;
}){
 const {path,section,account,checkedAccount,phase,workspace,experience}=input;
 if(path!=="/"||section==="more"||!account||checkedAccount!==account||phase!=="ready"||
  !workspace||!experience||!canUseExperience(workspace,experience))return null;
 return destinationRoute(experience==="office"?"home":"my-day",workspace.id);
}
