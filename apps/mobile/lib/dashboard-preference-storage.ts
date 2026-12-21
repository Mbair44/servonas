import * as SecureStore from "expo-secure-store";
import {dashboardKey} from "./dashboard-layout";

// Serialize index and cache operations so sign-out cleanup cannot race an in-flight write.
let queue:Promise<unknown>=Promise.resolve();
const generations=new Map<string,number>();
function serial<T>(operation:()=>Promise<T>):Promise<T>{
 const next=queue.then(operation,operation);queue=next.catch(()=>undefined);return next;
}
const indexKey=(user:string)=>`servonas.dashboard.index.${user}`;
const cacheKey=(user:string,business:string)=>`${dashboardKey(user,business)}.sync`;
async function index(user:string):Promise<string[]>{
 try{return JSON.parse(await SecureStore.getItemAsync(indexKey(user))??"[]");}catch{return [];}
}
export function dashboardStorage(user:string,business:string){
 const key=cacheKey(user,business),legacy=dashboardKey(user,business),generation=generations.get(user)??0;
 return {
  read:()=>serial(()=>SecureStore.getItemAsync(key)),
  legacy:()=>serial(()=>SecureStore.getItemAsync(legacy)),
  write:(value:string)=>serial(async()=>{
   if((generations.get(user)??0)!==generation)throw Error("Session ended");
   const keys=await index(user);
   if(!keys.includes(business))await SecureStore.setItemAsync(indexKey(user),JSON.stringify([...keys,business]));
   await SecureStore.setItemAsync(key,value);
  }),
  clear:()=>serial(async()=>{await SecureStore.deleteItemAsync(key);await SecureStore.deleteItemAsync(legacy);}),
 };
}
export function clearDashboardPreferences(user:string,workspaces:string[]=[]){
 generations.set(user,(generations.get(user)??0)+1);
 return serial(async()=>{
  const keys=[...new Set([...await index(user),...workspaces])];
  for(const business of keys){
   await SecureStore.deleteItemAsync(cacheKey(user,business));
   await SecureStore.deleteItemAsync(dashboardKey(user,business));
  }
  await SecureStore.deleteItemAsync(indexKey(user));
 });
}
