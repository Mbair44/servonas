import {useEffect,useMemo,useSyncExternalStore} from "react";
import {AppState} from "react-native";
import {getDashboardPreferences,saveDashboardPreferences} from "./api";
import {DashboardPreferenceSync} from "./dashboard-preference-sync";
import {dashboardStorage} from "./dashboard-preference-storage";
import type {Widget} from "./dashboard-layout";

export function useDashboardPreferences(user:string,business:string,eligible:Widget[]){
 const signature=eligible.join(",");
 const instance=useMemo(()=>({controller:new DashboardPreferenceSync({
  ...dashboardStorage(user,business),
  get:()=>getDashboardPreferences(business,user),
  put:(layout,revision)=>saveDashboardPreferences(business,layout,revision,user),
 },signature.split(",") as Widget[]),generation:0}),[user,business,signature]);
 const {controller}=instance;
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 useEffect(()=>{
  const generation=++instance.generation;
  void controller.start();
  const listener=AppState.addEventListener("change",value=>{if(value==="active")void controller.refresh();});
  return()=>{listener.remove();queueMicrotask(()=>{if(instance.generation===generation)controller.dispose();});};
 },[controller,instance]);
 useEffect(()=>{
  if(!state.pending||state.conflict||state.revoked)return;
  const timer=setInterval(()=>{if(AppState.currentState==="active")void controller.refresh();},30000);
  return()=>clearInterval(timer);
 },[controller,state.pending,state.conflict,state.revoked]);
 return {state,controller};
}
