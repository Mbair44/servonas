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
let version=1;
const actions:EditorActions={
 save:async(v,d)=>params.has("conflict")?{ok:false,conflict:true,message:"Another editor saved this draft."}:v!==version?{ok:false,conflict:true,message:"Another editor saved this draft."}:
  !validateDocument(d)||!initial.eligible.includes(d.template)?{ok:false,message:"Invalid draft."}:{ok:true,version:++version},
 optIn:async()=>({ok:true,document:fixture.document,version:1}),
 upload:async()=>({ok:false,message:"Uploads require an authorized workspace."}),
};
createRoot(document.getElementById("root")!).render(<WebsiteEditor initial={initial} actions={actions}/>);
