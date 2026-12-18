import type {Workspace} from "@servonas/shared";
import type {Experience} from "./preferences";
import {canUseExperience} from "./destinations";

export type NavigationSnapshot = {
 userId:string|null;
 workspaces:Workspace[];
 workspaceId:string|null;
 experience:Experience|null;
 phase:"restoring"|"switching"|"ready"|"signed-out"|"error";
 revision:number;
};
type Selection={workspaceId:string|null;experience:Experience|null};
type Ports={
 authorize:(signal:AbortSignal)=>Promise<{user:{id:string};workspaces:Workspace[]}>;
 read:()=>Promise<{workspace:string|null;experience:string|null}>;
 write:(selection:Selection)=>Promise<unknown>;
 reset:(previous:string|null,next:string|null)=>void;
};
export function eligibleExperience(workspace:Workspace,preferred:string|null):Experience|null{
 if((preferred==="office"||preferred==="technician")&&canUseExperience(workspace,preferred))return preferred;
 return canUseExperience(workspace,"office")?"office":canUseExperience(workspace,"technician")?"technician":null;
}

/** Owns membership validation, selection and request generations across every route. */
export class NavigationState {
 private snapshot:NavigationSnapshot={userId:null,workspaces:[],workspaceId:null,experience:null,phase:"restoring",revision:0};
 private listeners=new Set<()=>void>();
 private generation=0;
 private controller:AbortController|null=null;
 private writes:Promise<unknown>=Promise.resolve();
 constructor(private ports:Ports){}
 getSnapshot=()=>this.snapshot;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private publish(next:NavigationSnapshot){this.snapshot=next;for(const listener of this.listeners)listener();}
 private begin(){this.controller?.abort();this.controller=new AbortController();return {id:++this.generation,signal:this.controller.signal};}
 private save(selection:Selection,id:number){
  const next=this.writes.catch(()=>undefined).then(()=>id===this.generation?this.ports.write(selection):undefined);
  this.writes=next;return next;
 }
 async session(userId:string|null){
  const {id,signal}=this.begin();
  this.ports.reset(this.snapshot.workspaceId,null);
  this.publish({userId,workspaces:[],workspaceId:null,experience:null,phase:userId?"restoring":"signed-out",revision:id});
  if(!userId)return;
  try{
   const [saved,me]=await Promise.all([this.ports.read(),this.ports.authorize(signal)]);
   if(id!==this.generation)return;
   if(me.user.id!==userId)throw Error("Account changed");
   const workspace=me.workspaces.find(w=>w.id===saved.workspace)??me.workspaces[0]??null;
   const experience=workspace?eligibleExperience(workspace,saved.experience):null;
   const selection={workspaceId:workspace?.id??null,experience};
   this.publish({userId,workspaces:me.workspaces,...selection,phase:"ready",revision:id});
   await this.save(selection,id);
  }catch{if(id===this.generation)this.publish({...this.snapshot,phase:"error"});}
 }
 async select(workspaceId:string,experience?:Experience|null):Promise<boolean>{
  const userId=this.snapshot.userId;
  if(!userId)return false;
  const previous=this.snapshot.workspaceId,{id,signal}=this.begin();
  this.ports.reset(previous,workspaceId);
  this.publish({...this.snapshot,phase:"switching",workspaceId:null,experience:null,revision:id});
  try{
   const me=await this.ports.authorize(signal);
   if(id!==this.generation)return false;
   if(me.user.id!==userId)throw Error("Account changed");
   const workspace=me.workspaces.find(w=>w.id===workspaceId);
   const selected=workspace?eligibleExperience(workspace,experience??null):null;
   if(!workspace||(experience&&selected!==experience)){
    const fallback=me.workspaces[0]??null;
    const next=fallback?eligibleExperience(fallback,null):null;
    const selection={workspaceId:fallback?.id??null,experience:next};
    this.publish({userId,workspaces:me.workspaces,...selection,phase:"ready",revision:id});
    await this.save(selection,id);
    return false;
   }
   const selection={workspaceId,experience:selected};
   this.publish({userId,workspaces:me.workspaces,...selection,phase:"ready",revision:id});
   await this.save(selection,id);
   return id===this.generation;
  }catch{
   if(id===this.generation)this.publish({...this.snapshot,phase:"error",workspaceId:null,experience:null});
   return false;
  }
 }
}
