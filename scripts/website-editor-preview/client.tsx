import React from "react";
import {createRoot} from "react-dom/client";
import {WebsiteEditor} from "../../components/website-editor/WebsiteEditor";
import {previewFixture,applyPreviewScenario} from "../website-builder-preview/fixtures";
import {validateDocument} from "../../lib/website-builder/document";
import type {EditorData,EditorActions} from "../../lib/website-builder/editor-types";
const params=new URLSearchParams(location.search);
const template=params.get("template")??"wb_modern";
const fixture=applyPreviewScenario(previewFixture(
 (["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"].includes(template)?template:"wb_modern") as typeof import("../../lib/website-builder/registry").TemplateId
),params.get("scenario")??"");
if(params.get("scenario")==="foreign"){
 fixture.data.reviews=[{businessId:"other",author:"Private reviewer",quote:"Private review",rating:5}];
 fixture.data.inventory=[...fixture.data.inventory.map(i=>({...i,businessId:"other"}))];
}
const categories=[...new Set(fixture.data.inventory.map(i=>i.category).filter((v):v is string=>!!v))]
 .map((name,i)=>({id:"00000000-0000-4000-8000-"+String(800+i).padStart(12,"0"),name}));
fixture.data.inventory=fixture.data.inventory.map(i=>({...i,categoryId:categories.find(c=>c.name===i.category)?.id}));
const starter=new URLSearchParams(location.search).get("plan")!=="growth";
const initial:EditorData={slug:"sample-rentals",businessId:fixture.data.businessId,name:fixture.data.name,role:"owner",
 eligible:starter?["wb_playful","wb_modern"]:["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"],
 draft:{document:fixture.document,version:1},assets:[...fixture.data.images],inventory:fixture.data.inventory,
 categories,presentation:fixture.data};
let version=1, saved=structuredClone(fixture.document), attempts=0;
const sharedKey=params.get("shared")?"website-editor-preview:"+params.get("shared"):null;
if(sharedKey){
 const raw=localStorage.getItem(sharedKey);
 if(raw){const existing=JSON.parse(raw) as {version:number;document:typeof saved};version=existing.version;saved=existing.document;initial.draft={document:structuredClone(saved),version};}
 else localStorage.setItem(sharedKey,JSON.stringify({version,document:saved}));
}
const revision="00000000-0000-4000-8000-000000000901";
let pointer:string|null=revision;
const revisions=[{id:revision,template:saved.template,createdAt:"2026-12-18T18:30:00Z",actor:"Workspace owner",draftVersion:1}];
const documents=new Map([[revision,structuredClone(saved)]]);
const state=()=>({pointer,timezone:"America/Phoenix",revisions:[...revisions]});
initial.publication=state();
const delay=()=>new Promise(resolve=>setTimeout(resolve,650));
const actions:EditorActions={
 save:async(v,d)=>{
  await delay();attempts++;
  if(params.has("offline")&&attempts===1)throw new Error("Simulated connection interruption");
  if(params.has("conflict")&&attempts===1){version++;saved=structuredClone(saved);saved.pages[0].sections[0].heading="A newer saved heading";return {ok:false,conflict:true,message:"Another editor saved this draft."};}
  if(sharedKey){
   return navigator.locks.request(sharedKey,async()=>{
    const existing=JSON.parse(localStorage.getItem(sharedKey)!) as {version:number;document:typeof saved};
    if(v!==existing.version)return {ok:false as const,conflict:true,message:"Another editor saved this draft."};
    if(!validateDocument(d)||!initial.eligible.includes(d.template))return {ok:false as const,message:"Invalid draft."};
    version=existing.version+1;saved=structuredClone(d);
    localStorage.setItem(sharedKey,JSON.stringify({version,document:saved}));
    return {ok:true as const,version};
   });
  }
  if(v!==version)return {ok:false,conflict:true,message:"Another editor saved this draft."};
  if(!validateDocument(d)||!initial.eligible.includes(d.template))return {ok:false,message:"Invalid draft."};
  saved=structuredClone(d);return {ok:true,version:++version};
 },
 loadDraft:async()=>sharedKey?JSON.parse(localStorage.getItem(sharedKey)!):({document:structuredClone(saved),version}),
 loadRevision:async id=>documents.get(id)??null,
 refreshPublication:async()=>state(),
 publish:async(v,p)=>{
  await delay();if(v!==version||p!==pointer)return {ok:false,conflict:true,message:"Version changed."};
  const id="00000000-0000-4000-8000-"+String(902+revisions.length).padStart(12,"0");
  documents.set(id,structuredClone(saved));revisions.unshift({id,template:saved.template,createdAt:new Date().toISOString(),actor:"Workspace owner",draftVersion:v});pointer=id;
  return {ok:true,state:state()};
 },
 rollback:async(id,p)=>{await delay();if(p!==pointer||!documents.has(id))return {ok:false,conflict:true,message:"Version changed."};pointer=id;return {ok:true,state:state()};},
 optIn:async()=>({ok:true,document:fixture.document,version:1}),
 upload:async()=>({ok:false,message:"Uploads require an authorized workspace."}),
};
createRoot(document.getElementById("root")!).render(<WebsiteEditor initial={initial} actions={actions}/>);
