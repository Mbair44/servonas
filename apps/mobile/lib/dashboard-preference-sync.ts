import type {DashboardPreference} from "@servonas/shared";
import {defaultLayout,readLayout,type Layout,type Widget} from "./dashboard-layout";

export type CachedDashboard={layout:Layout;revision:number|null;pending:boolean};
export type DashboardSyncState={eligible:Widget[];layout:Layout;revision:number|null;pending:boolean;conflict:DashboardPreference|null;loading:boolean;busy:boolean;error:string|null;revoked:boolean};
export type DashboardSyncPorts={
 read:()=>Promise<string|null>;write:(value:string)=>Promise<void>;legacy:()=>Promise<string|null>;clear:()=>Promise<void>;
 get:()=>Promise<DashboardPreference>;put:(layout:Layout,revision:number|null)=>Promise<DashboardPreference>;
};
const status=(error:unknown)=>typeof error==="object"&&error!==null&&"status" in error?Number(error.status):-1;
const same=(a:Layout,b:Layout)=>JSON.stringify(a)===JSON.stringify(b);

/** One controller per authenticated user and workspace. Network responses after disposal are ignored. */
export class DashboardPreferenceSync{
 private state:DashboardSyncState;
 private listeners=new Set<()=>void>();
 private disposed=false;
 private baseEligible:Widget[];
 private running=false;
 constructor(private ports:DashboardSyncPorts,private eligible:Widget[]){
  this.baseEligible=[...eligible];
  this.state={eligible:[...eligible],layout:defaultLayout(eligible),revision:null,pending:false,conflict:null,loading:true,busy:false,error:null,revoked:false};
 }
 getSnapshot=()=>this.state;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 dispose(){this.disposed=true;this.listeners.clear();}
 private update(patch:Partial<DashboardSyncState>){if(this.disposed)return;this.state={...this.state,...patch};this.listeners.forEach(l=>l());}
 private permissions(remote:DashboardPreference){
  const eligible=this.baseEligible.filter(id=>id!=="financial"||remote.layout.some(w=>w.id==="financial"));
  this.eligible=eligible;
  this.update({eligible});
 }
 private safe(layout:Layout){return readLayout(JSON.stringify(layout),this.eligible);}
 private async cache(){
  if(this.disposed)return;
  const {layout,revision,pending}=this.state;
  await this.ports.write(JSON.stringify({layout,revision,pending} satisfies CachedDashboard));
 }
 private async failure(error:unknown){
  if(this.disposed)return;
  if([401,403,404].includes(status(error))){
   this.update({layout:defaultLayout(this.eligible),revision:null,pending:false,conflict:null,revoked:true,error:"Dashboard access was revoked. Refresh your workspace."});
   await this.ports.clear().catch(()=>undefined);
  }else this.update({error:"Unable to sync dashboard preferences. Your saved changes remain on this device."});
 }
 private async accept(remote:DashboardPreference){
  this.update({layout:this.safe(remote.layout),revision:remote.revision,pending:false,conflict:null,error:null});
  await this.cache();
 }
 private async send(layout:Layout,revision:number|null){
  const remote=await this.ports.put(this.safe(layout),revision);
  if(this.disposed)return;
  this.permissions(remote);
  if(remote.status==="conflict"){
   this.update({layout:this.safe(layout),revision,pending:true,conflict:remote,error:null});await this.cache();
  }else await this.accept(remote);
 }
 async start(){
  if(this.running||this.disposed)return;
  this.running=true;
  try{
   const raw=await this.ports.read();
   if(this.disposed)return;
   if(raw){
    try{
     const value=JSON.parse(raw) as CachedDashboard;
     if(Array.isArray(value.layout)&&typeof value.pending==="boolean"&&(value.revision===null||Number.isSafeInteger(value.revision)&&value.revision>0))
      this.update({layout:this.safe(value.layout),revision:value.revision,pending:value.pending});
    }catch{/* Invalid cache is replaced by the server response. */}
   }
   this.update({loading:false});
   await this.reconcile(!raw);
  }catch(error){this.update({loading:false});await this.failure(error);}
  finally{this.running=false;}
 }
 private async reconcile(importLegacy=false){
  const remote=await this.ports.get();
  if(this.disposed)return;
  this.permissions(remote);
  if(this.state.pending){
   if(same(this.state.layout,this.safe(remote.layout))&&remote.revision!==null){await this.accept(remote);return;}
   if(this.state.revision!==remote.revision){
    this.update({conflict:remote,error:null});return;
   }
   await this.send(this.state.layout,this.state.revision);return;
  }
  if(importLegacy&&remote.revision===null){
   const legacy=await this.ports.legacy();
   if(this.disposed)return;
   if(legacy){
    const layout=readLayout(legacy,this.eligible);
    this.update({layout,revision:null,pending:true});await this.cache();
    await this.send(layout,null);return;
   }
  }
  await this.accept(remote);
 }
 async refresh(){
  if(this.running||this.disposed)return;
  this.running=true;this.update({busy:true});
  try{await this.reconcile();}catch(error){await this.failure(error);}
  finally{this.running=false;this.update({busy:false});}
 }
 async save(layout:Layout):Promise<boolean>{
  if(this.running||this.disposed||this.state.revoked||this.state.conflict)return false;
  this.running=true;this.update({busy:true});
  try{
   const previous=this.state;
   this.update({layout:this.safe(layout),pending:true,error:null});
   try{await this.cache();}catch{this.update({...previous,error:"Could not save preferences on this device."});return false;}
   await this.send(this.state.layout,this.state.revision);
   return !this.state.conflict;
  }catch(error){
   if([0,502,503,504].includes(status(error))){
    this.update({error:"Saved on this device. Sync will resume when you reconnect."});return true;
   }
   await this.failure(error);return false;
  }finally{this.running=false;this.update({busy:false});}
 }
 async resolve(choice:"server"|"mine"){
  if(this.running||this.disposed||!this.state.conflict)return;
  const remote=this.state.conflict,local=this.state.layout;
  this.running=true;this.update({busy:true});
  try{
   if(choice==="server")await this.accept(remote);
   else{
    this.update({revision:remote.revision,conflict:null,pending:true});await this.cache();
    await this.send(local,remote.revision);
   }
  }catch(error){await this.failure(error);}
  finally{this.running=false;this.update({busy:false});}
 }
}
