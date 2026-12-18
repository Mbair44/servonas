import {parseAppearance,type AppearancePreference} from "./theme";
export const appearanceKey="servonas.mobile.appearance";
type Storage={getItemAsync:(key:string)=>Promise<string|null>;setItemAsync:(key:string,value:string)=>Promise<void>};
export function createAppearanceStore(storage:Storage){
 let writes=Promise.resolve();
 return {
  read:async()=>parseAppearance(await storage.getItemAsync(appearanceKey)),
  write:(value:AppearancePreference)=>{
   const next=writes.catch(()=>undefined).then(()=>storage.setItemAsync(appearanceKey,value));
   writes=next;
   return next;
  }
 };
}
