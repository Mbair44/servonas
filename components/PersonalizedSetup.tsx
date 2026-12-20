"use client";
import {useEffect,useRef,useState} from "react";
import {setupGoals,goalDestination,type SetupGoal,type SetupProgress} from "@/lib/personalizedSetup";
import {updateSetup} from "@/app/app/[businessSlug]/setup/actions";

export function PersonalizedSetup({slug,initial,editGoals}:{slug:string;initial:SetupProgress;editGoals:boolean}){
 const [progress,setProgress]=useState(initial);
 const [selected,setSelected]=useState<SetupGoal[]>(initial.goals);
 const [editing,setEditing]=useState(editGoals||!initial.choice_made);
 const [status,setStatus]=useState(initial.choice_made?"Saved":"Optional setup");
 const [busy,setBusy]=useState(false);
 const [conflict,setConflict]=useState(false);
 const latest=useRef(initial),selection=useRef(initial.goals),saved=useRef(JSON.stringify(initial.goals));
 const queue=useRef<Promise<boolean>>(Promise.resolve(true));
 const blocked=useRef(false);
 const base=`/app/${encodeURIComponent(slug)}`;
 function persistGoals(){
  const work=queue.current.then(async()=>{
   if(blocked.current)return false;
   const goals=[...selection.current],signature=JSON.stringify(goals);
   if(saved.current===signature&&latest.current.choice_made)return true;
   setStatus("Saving…");
   try{
    const result=await updateSetup(slug,latest.current.version,{goals});
    if(!result.ok){blocked.current=result.conflict;setConflict(result.conflict);setStatus(result.message);return false;}
    latest.current=result.data;setProgress(result.data);saved.current=signature;
    setStatus(JSON.stringify(selection.current)===signature?"Saved":"Unsaved changes");return true;
   }catch{setStatus("Save failed. Your selections are still here.");return false;}
  });queue.current=work;return work;
 }
 useEffect(()=>{
  if(!editing||blocked.current||JSON.stringify(selected)===saved.current)return;
  const timer=window.setTimeout(()=>void persistGoals(),700);return()=>window.clearTimeout(timer);
 // The queue always reads the latest selection and version.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[selected,editing,progress.version]);
 useEffect(()=>{
  const warn=(e:BeforeUnloadEvent)=>{if(editing&&JSON.stringify(selection.current)!==saved.current){e.preventDefault();e.returnValue="";}};
  window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
 },[editing]);
 function toggle(id:SetupGoal){const next=selection.current.includes(id)?selection.current.filter(g=>g!==id):[...selection.current,id];selection.current=next;setSelected(next);setStatus("Unsaved changes");}
 async function finish(skip=false){
  setBusy(true);
  if(skip){selection.current=[];setSelected([]);}
  const ok=await persistGoals();setBusy(false);
  if(ok){setEditing(false);setStatus("Saved");window.history.replaceState(null,"",base+"/setup");}
 }
 async function task(id:SetupGoal,state:"opened"|"deferred"|"active"){
  if(busy||blocked.current)return;
  setBusy(true);setStatus("Saving…");
  try{
   const result=await updateSetup(slug,latest.current.version,{task:id,state});
   if(!result.ok){blocked.current=result.conflict;setConflict(result.conflict);setStatus(result.message);return;}
   latest.current=result.data;setProgress(result.data);setStatus("Saved");
   if(state==="opened")window.location.assign(goalDestination(slug,id));
  }catch{setStatus("Save failed. Please try again.");}finally{setBusy(false);}
 }
 return <section className="setup-card personalized-setup">
  <div className="setup-kicker">Workspace setup</div><h1>{editing?"What would you like to do?":"Your setup plan"}</h1>
  <p>{editing?"Choose any goals that fit your business. You can skip this step or change your goals later.":"These tasks are suggestions for your selected goals. Opening a task never activates a feature."}</p>
  {editing?<fieldset className="setup-journeys" disabled={busy||conflict}><legend>Business goals</legend>
   {setupGoals.map(g=><label key={g.id}><input type="checkbox" checked={selected.includes(g.id)} onChange={()=>toggle(g.id)}/><span><strong>{g.label}</strong></span></label>)}
  </fieldset>:<div className="setup-task-list">
   {!progress.goals.length&&<p>No setup goals selected. Your dashboard is ready whenever you are.</p>}
   {progress.goals.map(id=>{const g=setupGoals.find(x=>x.id===id)!;const state=progress.task_states[id];return <article className="setup-task" key={id}>
    <h2>{g.label}</h2><p><strong>When you activate:</strong> {g.need}</p>
    {state==="deferred"?<><p>Skipped for now</p><button type="button" className="text-button" disabled={busy||conflict} onClick={()=>void task(id,"active")}>Resume task</button></>:<>
     {state==="opened"&&<p>Previously opened</p>}
     <button type="button" className="sv-button" disabled={busy||conflict} onClick={()=>void task(id,"opened")}>{{inventory:"Add rental inventory",bookings:"Create a manual booking",website:"Edit website",online_bookings:"Configure online bookings",payments:"Review payment settings",employees:"Manage team",communications:"Review communications"}[id]}</button>
     <button type="button" className="text-button" disabled={busy||conflict} onClick={()=>void task(id,"deferred")}>Skip for now</button></>}
   </article>})}
  </div>}
  <p role="status" aria-live="polite">{status}</p>
  {conflict&&<button type="button" className="text-button" onClick={()=>{if(window.confirm("Reload saved preferences? Unsaved selections will be replaced."))window.location.reload();}}>Reload saved preferences</button>}
  {editing?<div className="setup-navigation">
   <button type="button" className="sv-button" disabled={busy||conflict} onClick={()=>void finish()}>Save and continue</button>
   <button type="button" className="text-button" disabled={busy||conflict} onClick={()=>void finish(true)}>Skip goal selection</button>
  </div>:<button type="button" className="text-button" onClick={()=>setEditing(true)}>Change business goals</button>}
  <div className="setup-links">
   <button type="button" className="text-button" disabled={busy||conflict} onClick={async()=>{
    setBusy(true);const ok=!editing||await persistGoals();setBusy(false);
    if(ok)window.location.assign(base);
   }}>{editing?"Save and continue later":"Go to dashboard"}</button>
   {editing&&<button type="button" className="text-button" disabled={busy||conflict} onClick={async()=>{
    setBusy(true);const ok=JSON.stringify(selection.current)===saved.current||await persistGoals();setBusy(false);
    if(ok)window.location.assign(base);
   }}>Go to dashboard</button>}
  </div>
 </section>;
}
