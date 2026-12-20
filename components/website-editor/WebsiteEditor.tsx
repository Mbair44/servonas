"use client";
import React,{useEffect,useMemo,useRef,useState,useTransition} from "react";
import {WebsiteTemplate} from "../../lib/website-builder/rendering/WebsiteTemplate";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";
import {layouts,sectionTypes,templateIds,templates,type SectionType,type TemplateId} from "../../lib/website-builder/registry";
import {validateDocument,type Page,type Section,type WebsiteDocument,type Destination} from "../../lib/website-builder/document";
import {colorContrast,move,newId,newSection,removePageReferences,switchTemplate,syncNavigation,validPageSlug} from "../../lib/website-builder/editor-state";
import {useDraftAutosave} from "../../lib/website-builder/use-draft-autosave";
import {formatPublicationDate,type PublicationState} from "../../lib/website-builder/publishing";
import type {EditorActions,EditorAsset,EditorData} from "../../lib/website-builder/editor-types";

const label=(value:string)=>value.replace(/^wb_/,"").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
const viewWidths={desktop:1440,tablet:768,mobile:375} as const;
type View=keyof typeof viewWidths;
type Panel="section"|"page"|"branding"|"templates";
type History={past:WebsiteDocument[];present:WebsiteDocument;future:WebsiteDocument[]};
const clone=<T,>(v:T):T=>structuredClone(v);
function Field({label:caption,value,onChange,max=180,multiline=false}:{label:string;value:string;onChange:(v:string)=>void;max?:number;multiline?:boolean}){
 return <label className="we-field"><span>{caption}</span>{multiline?
  <textarea value={value} maxLength={max} rows={4} onChange={e=>onChange(e.target.value)}/>:
  <input value={value} maxLength={max} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function Button({children,onClick,disabled=false,kind=""}:{children:React.ReactNode;onClick:()=>void;disabled?:boolean;kind?:string}){
 return <button type="button" className={"we-button "+kind} onClick={onClick} disabled={disabled}>{children}</button>;
}
export function WebsiteEditor({initial,actions}:{initial:EditorData;actions:EditorActions}){
 const [history,setHistory]=useState<History|null>(initial.draft?{past:[],present:clone(initial.draft.document),future:[]}:null);
 const [publication,setPublication]=useState<PublicationState|undefined>(initial.publication);
 const [dialog,setDialog]=useState<"publish"|"history"|"conflict"|"rollback"|"preview"|"success"|"activate"|"legacy"|null>(null);
 const [revisionId,setRevisionId]=useState("");
 const [revisionPreview,setRevisionPreview]=useState<WebsiteDocument|null>(null);
 const [remote,setRemote]=useState<{document:WebsiteDocument;version:number}|null>(null);
 const [busy,setBusy]=useState(false);
 const [expanded,setExpanded]=useState(false);
 const [assets,setAssets]=useState(initial.assets);
 const [pageId,setPageId]=useState(initial.draft?.document.pages[0].id??"");
 const [sectionId,setSectionId]=useState(initial.draft?.document.pages[0]?.sections[0]?.id??"");
 const [panel,setPanel]=useState<Panel>("section");
 const [view,setView]=useState<View>("desktop");
 useEffect(()=>{if(window.matchMedia("(max-width: 760px)").matches)setView("mobile");},[]);
 const [mobileTab,setMobileTab]=useState<"pages"|"preview"|"settings">("preview");
 const [addType,setAddType]=useState<SectionType>("rich_text");
 const [mediaTarget,setMediaTarget]=useState<"logo"|"section"|null>(null);
 const [selectedMedia,setSelectedMedia]=useState<string[]>([]);
 const [uploadFile,setUploadFile]=useState<File|null>(null);
 const [uploadAlt,setUploadAlt]=useState("");
 const [notice,setNotice]=useState("");
 const [conflict,setConflict]=useState(false);
 const [inventorySearch,setInventorySearch]=useState("");
 const [startTemplate,setStartTemplate]=useState<TemplateId>(initial.eligible[0]??"wb_playful");
 const [pending,startTransition]=useTransition();
 const scrollRef=useRef<HTMLDivElement>(null),previewRef=useRef<HTMLDivElement>(null);
 const [size,setSize]=useState({scale:1,height:600});
 useEffect(()=>{
  const scroll=scrollRef.current,preview=previewRef.current;
  if(!scroll||!preview)return;
  const measure=()=>{
   const padding=parseFloat(getComputedStyle(scroll).paddingLeft)*2;
   const scale=Math.min(1,(scroll.clientWidth-padding)/viewWidths[view]);
   if(scale>0)setSize({scale,height:preview.offsetHeight});
  };
  const observer=new ResizeObserver(measure);observer.observe(scroll);observer.observe(preview);measure();
  return ()=>observer.disconnect();
 },[view,history===null,mobileTab]);
 const doc=history?.present;

 const page=doc?.pages.find(p=>p.id===pageId)??doc?.pages[0];
 const section=page?.sections.find(s=>s.id===sectionId);
 const contrast=doc?colorContrast(doc.tokens.secondary,doc.tokens.background):21;
 const invalidSlugs=!!doc?.pages.some(p=>p.kind!=="home"&&!validPageSlug(p.slug,doc.pages,p.id));
 const eligibleTemplate=!!doc&&initial.eligible.includes(doc.template);
 const valid=!!doc&&validateDocument(doc)&&!invalidSlugs&&contrast>=4.5&&eligibleTemplate;
 const autosave=useDraftAutosave(doc,initial.draft?.version??1,actions,valid);
 const dirty=autosave.dirty;
 useEffect(()=>{
  const root=previewRef.current;
  if(!root||panel!=="section"||!section)return;
  const node=root.querySelector<HTMLElement>('[id="'+section.id+'"]');
  if(!node)return;
  node.classList.add("we-selected-section");
  return ()=>node.classList.remove("we-selected-section");
 },[section,panel,doc,view]);
 const ctx=useMemo(()=>{
  if(!doc||!page)return null;
  return createRenderContext({document:doc,pageSlug:page.slug,pageHref:p=>"#preview-"+p.id,
   data:{...initial.presentation,images:[...assets,...initial.presentation.images]}});
 },[doc,page,assets,initial]);
 useEffect(()=>{
  if(!dialog)return;
  const previous=document.activeElement as HTMLElement|null;
  const modal=document.querySelector<HTMLElement>('.we-modal[aria-label="Website publication"]');
  const focusable=()=>Array.from(modal?.querySelectorAll<HTMLElement>("button:not(:disabled),a[href],input:not(:disabled)")??[]);
  focusable()[0]?.focus();
  const key=(e:KeyboardEvent)=>{
   if(e.key==="Escape"&&!busy){setDialog(null);return;}
   if(e.key!=="Tab")return;
   const items=focusable(),first=items[0],last=items.at(-1);
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  };
  document.addEventListener("keydown",key);
  return ()=>{document.removeEventListener("keydown",key);previous?.focus();};
 },[dialog,busy]);
 useEffect(()=>{
  if(!mediaTarget)return;
  const previous=document.activeElement as HTMLElement|null;
  const dialog=document.querySelector<HTMLElement>(".we-modal");
  const focusable=()=>Array.from(dialog?.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)")??[]);
  focusable()[0]?.focus();
  const key=(e:KeyboardEvent)=>{
   if(e.key==="Escape"){setMediaTarget(null);return;}
   if(e.key!=="Tab")return;
   const items=focusable(),first=items[0],last=items.at(-1);
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  };
  document.addEventListener("keydown",key);
  return ()=>{document.removeEventListener("keydown",key);previous?.focus();};
 },[mediaTarget]);
 useEffect(()=>{
  if(!dirty)return;
  const handler=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
  window.addEventListener("beforeunload",handler);return ()=>window.removeEventListener("beforeunload",handler);
 },[dirty]);
 useEffect(()=>{
  if(!dirty)return;
  const guard=(e:MouseEvent)=>{
   const a=(e.target as Element|null)?.closest?.("a[href]") as HTMLAnchorElement|null;
   if(!a||a.target==="_blank"||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.closest(".we-preview-container"))return;
   if(!window.confirm("Your draft has unsaved changes. Leave this editor?")){e.preventDefault();e.stopPropagation();}
  };
  document.addEventListener("click",guard,true);return ()=>document.removeEventListener("click",guard,true);
 },[dirty]);
 function change(fn:(d:WebsiteDocument)=>WebsiteDocument|void){
  setHistory(h=>{
   if(!h)return h;
   const next=clone(h.present);const result=fn(next)??next;
   if(JSON.stringify(result)===JSON.stringify(h.present))return h;
   return {past:[...h.past,h.present].slice(-80),present:result,future:[]};
  });
  setNotice("");
 }
 function editPage(fn:(p:Page,d:WebsiteDocument)=>void){
  if(!page)return;
  change(d=>{const p=d.pages.find(p=>p.id===page.id);if(p)fn(p,d);});
 }
 function editSection(fn:(s:Section)=>void){
  if(!section)return;
  editPage(p=>{const s=p.sections.find(s=>s.id===section.id);if(s)fn(s);});
 }
 function selectSection(id:string){
  setSectionId(id);setPanel("section");setMobileTab("settings");
  const node=previewRef.current?.querySelector<HTMLElement>('[id="'+id+'"]'),scroll=scrollRef.current;
  if(node&&scroll&&window.innerWidth>760){
   const top=node.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop-12;
   scroll.scrollTo({top,behavior:"smooth"});
  }
 }
 function undo(){setHistory(h=>!h||!h.past.length?h:{past:h.past.slice(0,-1),present:h.past[h.past.length-1],future:[h.present,...h.future]});}
 function redo(){setHistory(h=>!h||!h.future.length?h:{past:[...h.past,h.present],present:h.future[0],future:h.future.slice(1)});}
 async function changeRenderer(target:"legacy"|"builder"){
  if(!actions.changeRenderer)return;
  setBusy(true);
  try{const r=await actions.changeRenderer(target,true);
   if(!r.ok){setNotice(r.message);return;}
   setPublication(r.state);setNotice(target==="builder"?"Your new website is now live.":"Your previous website design is now live.");
   setDialog(null);
  }catch{setNotice("The website status could not be confirmed. Refresh before trying again.");}
  finally{setBusy(false);}
 }
 async function showHistory(){
  setDialog("history");
  if(actions.refreshPublication)try{setPublication(await actions.refreshPublication());}catch{setNotice("Could not refresh revision history.");}
 }
 async function loadMore(){
  if(!actions.moreRevisions||!publication)return;
  setBusy(true);
  try{
   const next=await actions.moreRevisions(publication.revisions.length);
   setPublication({...next,revisions:[...publication.revisions,...next.revisions.filter(r=>!publication.revisions.some(old=>old.id===r.id))]});
  }catch{setNotice("Could not load older revisions. Try again.");}
  finally{setBusy(false);}
 }
 function save(){void autosave.saveNow();}
 async function openConflict(){
  if(!actions.loadDraft)return;
  setBusy(true);
  try{setRemote(await actions.loadDraft());setDialog("conflict");}
  catch{setNotice("Could not load the other draft. Check your connection and retry.");}
  finally{setBusy(false);}
 }
 function downloadDraft(document:WebsiteDocument,name:string){
  const url=URL.createObjectURL(new Blob([JSON.stringify(document,null,2)],{type:"application/json"}));
  const a=window.document.createElement("a");a.href=url;a.download=name+".json";a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function resolveConflict(keepLocal:boolean){
  if(!remote||!doc)return;
  autosave.rebase(remote.document,remote.version);
  if(!keepLocal)setHistory(h=>h?{past:[...h.past,h.present].slice(-80),present:clone(remote.document),future:[]}:h);
  else setHistory(h=>h?{past:[...h.past,clone(remote.document)].slice(-80),present:h.present,future:[]}:h);
  setDialog(null);setRemote(null);setNotice(keepLocal?"Local draft retained. Autosave will save it against the reviewed version.":"Remote draft loaded. Your previous edits remain available with Undo.");
 }
 async function publish(){
  if(!actions.publish||!valid)return;
  setBusy(true);
  try{
   const v=await autosave.saveNow();
   if(v===null){setDialog(null);return;}
   const result=await actions.publish(v,publication?.pointer??null);
   if(!result.ok){setNotice(result.message);setDialog(null);
    if(result.conflict&&actions.refreshPublication)setPublication(await actions.refreshPublication());return;}
   setPublication(result.state);setDialog("success");setNotice("Website revision published.");
  }catch{setNotice("Publication could not be confirmed. Refresh history before retrying.");setDialog(null);}
  finally{setBusy(false);}
 }
 async function inspectRevision(id:string){
  if(!actions.loadRevision)return;
  setBusy(true);
  try{const d=await actions.loadRevision(id);if(!d){setNotice("Revision unavailable.");return;}
   setRevisionId(id);setRevisionPreview(d);setDialog("preview");
  }catch{setNotice("Could not load revision.");}finally{setBusy(false);}
 }
 function restoreRevision(){
  if(!revisionPreview)return;
  change(()=>clone(revisionPreview));setPageId(revisionPreview.pages[0].id);setSectionId("");setDialog(null);
  setNotice("Revision restored into the draft. The published revision is unchanged.");
 }
 async function rollback(){
  if(!actions.rollback)return;
  setBusy(true);
  try{const r=await actions.rollback(revisionId,publication?.pointer??null);
   if(!r.ok){setNotice(r.message);if(r.conflict&&actions.refreshPublication)setPublication(await actions.refreshPublication());setDialog("history");return;}
   setPublication(r.state);setDialog(null);setNotice("Published pointer rolled back. Draft remains unchanged.");
  }catch{setNotice("Rollback could not be confirmed. Refresh history before retrying.");setDialog(null);}
  finally{setBusy(false);}
 }
 function start(){
  startTransition(async()=>{
   try{const r=await actions.optIn(startTemplate);
    if(!r.ok){setNotice(r.message);return;}
    setHistory({past:[],present:r.document,future:[]});autosave.rebase(r.document,r.version);setPageId(r.document.pages[0].id);setNotice("Draft created.");
   }catch{setNotice("Could not create the draft.");}
  });
 }
 function addPage(kind:Page["kind"]="custom"){
  if(!doc)return;
  const base=kind==="custom"?"New page":kind==="about"?"About Us":label(kind);
  let slug=base.toLowerCase().replace(/ /g,"-"),n=2;
  while(!validPageSlug(slug,doc.pages))slug=base.toLowerCase().replace(/ /g,"-")+"-"+n++;
  const id=newId();
  change(d=>{d.pages.push({id,kind,slug,title:base,description:"",inNavigation:true,sections:[newSection("rich_text")]});return syncNavigation(d);});
  setPageId(id);setSectionId("");setPanel("page");setMobileTab("settings");
 }
 function addSection(){
  const s=newSection(addType);
  editPage(p=>{const footer=p.sections.findIndex(s=>s.type==="footer");p.sections.splice(footer<0?p.sections.length:footer,0,s);});
  selectSection(s.id);
 }
 function shiftSection(delta:number){
  if(!section||!page)return;
  const i=page.sections.findIndex(s=>s.id===section.id),target=page.sections[i+delta];
  if(section.type==="footer"||target?.type==="footer")return;
  editPage(p=>{p.sections=move(p.sections,p.sections.findIndex(s=>s.id===section.id),delta);});
 }
 function openMedia(target:"logo"|"section"){
  setSelectedMedia(target==="logo"?(doc?.header.logoAssetId?[doc.header.logoAssetId]:[]):[...(section?.mediaIds??[])]);
  setMediaTarget(target);setUploadFile(null);setUploadAlt("");
 }
 function applyMedia(){
  if(mediaTarget==="logo")change(d=>{d.header.logoAssetId=selectedMedia[0]??null;});
  else editSection(s=>{
   s.mediaIds=selectedMedia;
   if(s.focalPoints)s.focalPoints=Object.fromEntries(Object.entries(s.focalPoints).filter(([id])=>selectedMedia.includes(id)));
   if(s.altTexts)s.altTexts=Object.fromEntries(Object.entries(s.altTexts).filter(([id])=>selectedMedia.includes(id)));
  });
  setMediaTarget(null);
 }
 function upload(){
  if(!uploadFile||!uploadAlt.trim())return;
  const form=new FormData();form.set("file",uploadFile);form.set("alt",uploadAlt);
  startTransition(async()=>{
   try{const r=await actions.upload(form);
    if(!r.ok){setNotice(r.message);return;}
    setAssets(a=>[r.asset,...a]);setSelectedMedia(a=>mediaTarget==="logo"?[r.asset.id]:[...a,r.asset.id]);
    setUploadFile(null);setUploadAlt("");setNotice("Image uploaded.");
   }catch{setNotice("Image upload failed.");}
  });
 }
 if(!doc||!history||!page)return <div className="we-start"><div className="we-start-card">
  <div className="we-kicker">Website studio</div><h1>Start your website draft</h1>
  <p>Choose a starting template. Your current website stays live while you work.</p>
  <label className="we-field">Starting template<select value={startTemplate} onChange={e=>setStartTemplate(e.target.value as TemplateId)}>
   {initial.eligible.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>
  <Button kind="primary" onClick={start} disabled={pending||initial.role!=="owner"||!initial.eligible.length}>Create draft</Button>
  {initial.role!=="owner"&&<p>The workspace owner can start the draft.</p>}{notice&&<p role="status">{notice}</p>}
 </div></div>;
 return <div className={"we-root we-mobile-"+mobileTab+(expanded?" we-expanded":"")}>
  <header className="we-header">
   <div><div className="we-kicker">Website studio</div><h1>Website editor</h1></div>
   <div className="we-header-actions"><span role="status" className={"we-status "+(dirty?"changed":"")}>{({saved:"Saved",unsaved:"Unsaved changes",saving:"Saving…",failed:"Save failed",conflict:"Draft conflict"})[autosave.status]}</span>
    <Button onClick={undo} disabled={!history.past.length}>Undo</Button><Button onClick={redo} disabled={!history.future.length}>Redo</Button>
    <Button onClick={save} disabled={!dirty||!valid||autosave.status==="saving"||autosave.status==="conflict"}>Save draft</Button>
    <Button onClick={()=>void showHistory()} disabled={!publication}>Revision history</Button>
    <Button kind="primary" onClick={()=>setDialog("publish")} disabled={!valid||!actions.publish||busy||autosave.status==="conflict"}>Publish website</Button>
   </div>
  </header>
  <div className="we-publication-bar">
   <span>{publication?.renderer==="builder"&&publication.pointer&&!dirty&&publication.publishedDraftVersion===autosave.version?
    "Published website":publication?.pointer?"Unpublished changes":"Saved draft"}</span>
   {publication?.publicUrl&&<a href={publication.publicUrl} target="_blank" rel="noopener noreferrer">
    {publication.renderer==="builder"?"View live website":"Website address"}</a>}
   {publication?.activationAllowed&&publication.renderer==="legacy"&&publication.pointer&&
    <Button onClick={()=>setDialog("activate")}>Activate new website</Button>}
   {publication?.renderer==="builder"&&actions.changeRenderer&&
    <Button onClick={()=>setDialog("legacy")}>Restore previous design</Button>}
  </div>
  {(notice||autosave.message)&&<div className="we-notice" role="status">{notice||autosave.message}
   {autosave.status==="conflict"&&<Button onClick={()=>void openConflict()} disabled={busy}>Review conflict</Button>}
   {autosave.status==="failed"&&<Button onClick={autosave.retry}>Retry save</Button>}</div>}
  {!valid&&<div className="we-notice" role="alert">{!eligibleTemplate?"This draft uses a template outside your current plan. Choose an eligible template to save or publish.":contrast<4.5?"Increase text and background contrast to 4.5:1.":"Check page URLs and field values before saving."}</div>}
  <nav className="we-mobile-tabs" aria-label="Editor panels">
   {(["pages","preview","settings"] as const).map(t=><Button key={t} kind={mobileTab===t?"active":""} onClick={()=>setMobileTab(t)}>{label(t)}</Button>)}
  </nav>
  <div className="we-workspace">
   <aside className="we-sidebar">
    <div className="we-sidebar-title">Site structure</div>
    <div className="we-side-tools">
     <Button kind={panel==="branding"?"active":""} onClick={()=>{setPanel("branding");setMobileTab("settings");}}>Branding</Button>
     <Button kind={panel==="templates"?"active":""} onClick={()=>{setPanel("templates");setMobileTab("settings");}}>Templates</Button>
    </div>
    <div className="we-subtitle">Pages</div>
    <div className="we-page-list">{doc.pages.map(p=><button type="button" key={p.id} className={p.id===page.id?"selected":""}
     onClick={()=>{setPageId(p.id);setSectionId("");setPanel("page");setMobileTab("preview");}}>{p.title||"Untitled page"}</button>)}</div>
    <Button onClick={()=>addPage()}>+ Add page</Button>
    <div className="we-subtitle">Sections</div>
    <Button onClick={()=>{setPanel("page");setMobileTab("settings");}}>Page settings</Button>
    <div className="we-section-list">{page.sections.map((s,i)=><button type="button" key={s.id}
     className={s.id===sectionId&&panel==="section"?"selected":""} onClick={()=>selectSection(s.id)}>
     <span>{String(i+1).padStart(2,"0")}</span> {s.heading||label(s.type)} {!s.visible&&<small>Hidden</small>}
    </button>)}</div>
    <label className="we-field">Section type<select value={addType} onChange={e=>setAddType(e.target.value as SectionType)}>
     {sectionTypes.map(t=><option key={t} value={t}>{label(t)}</option>)}</select></label>
    <Button onClick={addSection}>+ Add section</Button>
   </aside>
   <section className="we-canvas">
    <div className="we-canvas-toolbar"><div><strong>{page.title||"Untitled page"}</strong><small>Live draft preview</small></div>
     <Button onClick={()=>setExpanded(v=>!v)}>{expanded?"Exit expanded":"Expand preview"}</Button>
     <div className="we-view-controls" aria-label="Preview size">{(Object.keys(viewWidths) as View[]).map(v=>
      <Button key={v} kind={view===v?"active":""} onClick={()=>setView(v)}>{label(v)}</Button>)}</div>
    </div>
    <div className="we-preview-scroll" ref={scrollRef}><div className="we-preview-stage" style={{width:viewWidths[view]*size.scale,height:size.height*size.scale}}>
     <div className={"we-preview-container "+(panel==="section"&&section?"we-has-selection":"")} data-selected={section?.id} ref={previewRef} style={{width:viewWidths[view],transform:"scale("+size.scale+")"}}
     onClickCapture={e=>{
      const target=e.target as HTMLElement;
      const link=target.closest("a");
      if(link){
       e.preventDefault();
       const next=link.getAttribute("href")?.replace("#preview-","");
       if(next&&doc.pages.some(p=>p.id===next)){setPageId(next);setSectionId("");setPanel("page");}
       return;
      }
      if(target.closest("summary,button,input,select,textarea"))return;
      const id=target.closest("section[id],footer[id]")?.id;
      if(id&&page.sections.some(s=>s.id===id)){e.preventDefault();selectSection(id);}
     }}>
     {ctx?<WebsiteTemplate ctx={ctx}/>:<div className="we-preview-error">Complete valid page settings to preview.</div>}
    </div></div></div>
   </section>
   <aside className="we-inspector">
    <div className="we-sidebar-title">Settings</div>
    {panel==="templates"&&<><h2>Choose a template</h2><p>Preview your content in any template included in your plan.</p>
     <div className="we-template-list">{templateIds.map(id=><button type="button" key={id} disabled={!initial.eligible.includes(id)}
      className={doc.template===id?"selected":""} onClick={()=>change(d=>switchTemplate(d,id))}>
      <img className="we-template-thumb" src={"/website-template-thumbnails/"+id+".webp"} alt=""/><strong>{label(id)}</strong><small>{doc.template===id?"Selected":initial.eligible.includes(id)?"Preview template":"Requires Growth or Scale"}</small>
     </button>)}</div></>}
    {panel==="branding"&&<><h2>Branding</h2>
     <Button onClick={()=>openMedia("logo")}>Choose business logo</Button>
     {(["primary","secondary","background"] as const).map(k=><label className="we-color" key={k}>
      <span>{({primary:"Accent color",secondary:"Text color",background:"Background"})[k]}</span>
      <input type="color" value={doc.tokens[k]} onChange={e=>change(d=>{d.tokens[k]=e.target.value;})}/><code>{doc.tokens[k]}</code>
     </label>)}
     <p>Text contrast {contrast.toFixed(1)}:1</p>
     <label className="we-field">Font pairing<select value={doc.tokens.font} onChange={e=>change(d=>{d.tokens.font=e.target.value as typeof d.tokens.font;})}>
      <option value="sans">Contemporary sans</option><option value="serif">Traditional serif</option><option value="rounded">Friendly rounded</option></select></label>
     <label className="we-field">Button style<select value={doc.appearance?.button??"solid"} onChange={e=>change(d=>{d.appearance={button:e.target.value as "solid"|"outline"};})}>
      <option value="solid">Solid</option><option value="outline">Outline</option></select></label>
     <label className="we-field">Navigation appearance<select value={doc.header.layout} onChange={e=>change(d=>{d.header.layout=e.target.value as "inline"|"compact";})}>
      <option value="inline">Standard</option><option value="compact">Compact</option></select></label>
    </>}
    {panel==="page"&&<><h2>Page settings</h2>
     <Field label="Page name" value={page.title} onChange={v=>editPage((p,d)=>{p.title=v;Object.assign(d,syncNavigation(d));})}/>
     {page.kind!=="home"&&<Field label="URL slug" value={page.slug} max={80} onChange={v=>editPage(p=>{p.slug=v.toLowerCase();})}/>}
     {page.kind!=="home"&&!validPageSlug(page.slug,doc.pages,page.id)&&<p role="alert">Use a unique URL with lowercase letters, numbers and hyphens. Reserved URLs are unavailable.</p>}
     <label className="we-check"><input type="checkbox" checked={page.inNavigation} disabled={page.kind==="home"}
      onChange={e=>editPage((p,d)=>{p.inNavigation=e.target.checked;Object.assign(d,syncNavigation(d));})}/> Show in navigation</label>
     <Field label="SEO title" value={page.kind==="home"?doc.seo.title:page.seoTitle??""}
      onChange={v=>editPage((p,d)=>{if(p.kind==="home")d.seo.title=v;else p.seoTitle=v;})}/>
     <Field label="Meta description" value={page.kind==="home"?doc.seo.description:page.metaDescription??page.description} max={500} multiline
      onChange={v=>editPage((p,d)=>{if(p.kind==="home")d.seo.description=v;else p.metaDescription=v;})}/>
     <div className="we-row"><Button onClick={()=>addPage("about")}>Add About</Button><Button onClick={()=>addPage("contact")}>Add Contact</Button><Button onClick={()=>addPage("faq")}>Add FAQ</Button></div>
     <Button onClick={()=>addPage()}>Add custom page</Button>
     {page.kind!=="home"&&<Button kind="danger" onClick={()=>{
      change(d=>removePageReferences(d,page.id));
      setPageId(doc.pages.find(p=>p.kind==="home")!.id);setPanel("page");
     }}>Remove page</Button>}
    </>}
    {panel==="section"&&(!section?<><h2>Section settings</h2><p>Select a section in the sidebar or preview to edit it.</p>
     <Button onClick={()=>{setPanel("page");}}>Page settings</Button></>:<>
     <h2>{label(section.type)}</h2>
     <label className="we-check"><input type="checkbox" checked={section.visible} onChange={e=>editSection(s=>{s.visible=e.target.checked;})}/> Visible on page</label>
     <Field label="Heading" value={section.heading} onChange={v=>editSection(s=>{s.heading=v;})}/>
     <Field label="Description" value={section.body} max={4000} multiline onChange={v=>editSection(s=>{s.body=v;})}/>
     <label className="we-field">Layout<select value={section.layout} onChange={e=>editSection(s=>{s.layout=e.target.value;})}>
      {layouts[section.type].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
     <label className="we-field">Small screen layout<select value={section.responsive} onChange={e=>editSection(s=>{s.responsive=e.target.value as Section["responsive"];})}>
      <option value="stack">Stack</option><option value="auto">Automatic</option></select></label>
     {(section.type==="hero"||section.type==="gallery")&&<>
      <Button onClick={()=>openMedia("section")}>Choose images</Button>
      {section.mediaIds.map(id=><div key={id} className="we-media-edit">
       <strong>{assets.find(a=>a.id===id)?.alt??"Image"}</strong>
       <Field label="Image description" value={section.altTexts?.[id]??assets.find(a=>a.id===id)?.alt??""} max={500}
        onChange={v=>editSection(s=>{s.altTexts={...s.altTexts,[id]:v};})}/>
       {(["x","y"] as const).map(axis=><label className="we-field" key={axis}>{axis==="x"?"Horizontal focal point":"Vertical focal point"}
        <input type="range" min="0" max="100" value={section.focalPoints?.[id]?.[axis]??50}
         onChange={e=>editSection(s=>{s.focalPoints={...s.focalPoints,[id]:{x:50,y:50,...s.focalPoints?.[id],[axis]:Number(e.target.value)}};})}/></label>)}
       <Button onClick={()=>editSection(s=>{
        s.mediaIds=s.mediaIds.filter(x=>x!==id);
        if(s.altTexts)delete s.altTexts[id];if(s.focalPoints)delete s.focalPoints[id];
       })}>Remove image from section</Button>
      </div>)}
     </>}
     {section.type==="inventory"&&<>
      <p>Choose rentals or categories. Prices and availability come from inventory.</p>
      <div className="we-subtitle">Categories</div>
      {initial.categories.map(c=><label className="we-check" key={c.id}><input type="checkbox" checked={section.categoryIds?.includes(c.id)??false}
       onChange={e=>editSection(s=>{s.categoryIds=e.target.checked?[...(s.categoryIds??[]),c.id]:(s.categoryIds??[]).filter(id=>id!==c.id);})}/> {c.name}</label>)}
      <div className="we-subtitle">Featured rentals</div>
      <Field label="Search rentals" value={inventorySearch} onChange={setInventorySearch}/>
      <div className="we-option-list">{initial.inventory.filter(i=>i.name.toLowerCase().includes(inventorySearch.toLowerCase())).map(i=><label className="we-check" key={i.id}><input type="checkbox" checked={section.inventoryIds.includes(i.id)}
       onChange={e=>editSection(s=>{s.inventoryIds=e.target.checked?[...s.inventoryIds,i.id]:s.inventoryIds.filter(id=>id!==i.id);})}/> {i.name}</label>)}</div>
      {section.inventoryIds.map((id,i)=><div className="we-row" key={id}><span>{initial.inventory.find(x=>x.id===id)?.name??"Rental"}</span>
       <Button onClick={()=>editSection(s=>{s.inventoryIds=move(s.inventoryIds,i,-1);})} disabled={!i}>Up</Button>
       <Button onClick={()=>editSection(s=>{s.inventoryIds=move(s.inventoryIds,i,1);})} disabled={i===section.inventoryIds.length-1}>Down</Button>
       <Button onClick={()=>editSection(s=>{s.inventoryIds=s.inventoryIds.filter(x=>x!==id);})}>Remove</Button></div>)}
      <Button onClick={()=>editSection(s=>{s.inventoryIds=[];s.categoryIds=[];})}>Show all rentals</Button>
     </>}
     {section.type==="faq"&&<>
      {section.faqs.map((f,i)=><div className="we-media-edit" key={i}>
       <Field label="Question" value={f.question} max={500} onChange={v=>editSection(s=>{s.faqs[i].question=v;})}/>
       <Field label="Answer" value={f.answer} max={4000} multiline onChange={v=>editSection(s=>{s.faqs[i].answer=v;})}/>
       <Button onClick={()=>editSection(s=>{s.faqs.splice(i,1);})}>Remove question</Button></div>)}
      <Button onClick={()=>editSection(s=>{s.faqs.push({question:"",answer:""});})}>+ Add question</Button>
     </>}
     {section.type==="rich_text"&&<>
      {section.blocks.map((b,i)=><div className="we-media-edit" key={i}>
       <select value={b.type} aria-label="Text block type" onChange={e=>editSection(s=>{s.blocks[i].type=e.target.value as typeof b.type;})}>
        <option value="paragraph">Paragraph</option><option value="heading">Heading</option><option value="bullet">Bullet</option></select>
       <Field label="Text" value={b.text} max={4000} multiline onChange={v=>editSection(s=>{s.blocks[i].text=v;})}/>
       <Button onClick={()=>editSection(s=>{s.blocks.splice(i,1);})}>Remove block</Button></div>)}
      <Button onClick={()=>editSection(s=>{s.blocks.push({type:"paragraph",text:""});})}>+ Add text block</Button>
     </>}
     {(section.type==="hero"||section.type==="cta"||section.type==="footer")&&<>
      <div className="we-subtitle">Links</div>
      {section.links.map((l,i)=><div key={i} className="we-media-edit">
       <select aria-label="Link destination" value={l.kind==="page"?"page:"+l.pageId:l.kind}
        onChange={e=>editSection(s=>{const v=e.target.value;s.links[i]=v==="booking"?{kind:"booking"}:v==="external"?{kind:"external",url:""}:{kind:"page",pageId:v.slice(5)};})}>
        <option value="booking">Booking</option><option value="external">External link</option>
        {doc.pages.map(p=><option key={p.id} value={"page:"+p.id}>{p.title}</option>)}</select>
       {l.kind==="external"&&<Field label="HTTPS URL" value={l.url} max={2048} onChange={v=>editSection(s=>{s.links[i]={kind:"external",url:v} as Destination;})}/>}
       <Button onClick={()=>editSection(s=>{s.links.splice(i,1);})}>Remove link</Button></div>)}
      <Button onClick={()=>editSection(s=>{s.links.push({kind:"booking"});})}>+ Add link</Button>
     </>}
     <div className="we-subtitle">Section order</div>
     <div className="we-row"><Button onClick={()=>shiftSection(-1)} disabled={page.sections[0].id===section.id||section.type==="footer"}>Move up</Button>
      <Button onClick={()=>shiftSection(1)} disabled={page.sections.at(-1)?.id===section.id||section.type==="footer"||page.sections[page.sections.findIndex(s=>s.id===section.id)+1]?.type==="footer"}>Move down</Button></div>
     <Button onClick={()=>{const copy={...clone(section),id:newId()};editPage(p=>{p.sections.splice(p.sections.findIndex(s=>s.id===section.id)+1,0,copy);});setSectionId(copy.id);}}>Duplicate section</Button>
     <Button kind="danger" onClick={()=>{editPage(p=>{p.sections=p.sections.filter(s=>s.id!==section.id);});setSectionId("");}}>Remove section</Button>
    </>)}
   </aside>
  </div>
  {dialog&&<div className="we-modal-backdrop"><div className="we-modal" role="dialog" aria-modal="true" aria-label="Website publication">
   {dialog==="publish"&&<><h2>Publish website?</h2><p>This creates an immutable revision from the current draft. Your current website stays as it is until you activate the new design.</p>
    <p>Template: {label(doc.template)}. Booking and payment settings are unaffected.</p>
    <div className="we-row"><Button onClick={()=>setDialog(null)} disabled={busy}>Cancel</Button><Button kind="primary" onClick={()=>void publish()} disabled={busy}>{busy?"Publishing…":"Confirm publication"}</Button></div></>}
   {(dialog==="activate"||dialog==="legacy")&&<><h2>{dialog==="activate"?"Activate new website?":"Restore previous design?"}</h2>
    <p>{dialog==="activate"?"Your published design will replace the current website at its existing address. Booking and payments remain unchanged.":
     "Your existing website design will return at the same address. Your new design and revision history will be kept."}</p>
    <div className="we-row"><Button onClick={()=>setDialog(null)} disabled={busy}>Cancel</Button>
     <Button kind="primary" onClick={()=>void changeRenderer(dialog==="activate"?"builder":"legacy")} disabled={busy}>Confirm change</Button></div></>}
   {dialog==="success"&&<><h2>Publication successful</h2><p>An immutable revision was created. Your published design is saved. Activate it when you are ready.</p>
    <div className="we-row">{publication?.renderer==="builder"&&publication.publicUrl&&<a className="we-button" href={publication.publicUrl} target="_blank" rel="noopener noreferrer">View live website</a>}<Button onClick={()=>setDialog("history")}>View revision history</Button><Button kind="primary" onClick={()=>setDialog(null)}>Done</Button></div></>}
   {dialog==="history"&&<><h2>Revision history</h2><p>Times shown in {publication?.timezone}.{publication?.retentionTarget?` Retention target: ${publication.retentionTarget} revisions.`:""}</p>
    {!publication?.revisions.length&&<p>No published revisions yet.</p>}
    <div className="we-revisions">{publication?.revisions.map(r=><div key={r.id}><strong>{label(r.template)} {r.id===publication.pointer&&"· Current published"}</strong>
     <small>{formatPublicationDate(r.createdAt,publication.timezone)} · {r.actor}</small>
     <Button onClick={()=>void inspectRevision(r.id)} disabled={busy}>Preview revision</Button></div>)}</div>
    {publication?.hasMore&&actions.moreRevisions&&<Button onClick={()=>void loadMore()} disabled={busy}>Load older revisions</Button>}
    <Button onClick={()=>setDialog(null)}>Close</Button></>}
   {dialog==="preview"&&revisionPreview&&<><h2>Revision preview</h2>
    <div className="we-revision-preview">{(()=>{
     const p=revisionPreview.pages.find(p=>p.kind==="home")!;
     const preview=createRenderContext({document:revisionPreview,pageSlug:p.slug,pageHref:()=>"#",data:{...initial.presentation,images:[...assets,...initial.presentation.images]}});
     return preview?<WebsiteTemplate ctx={preview}/>:<p>Preview unavailable.</p>;
    })()}</div>
    <div className="we-row"><Button onClick={()=>setDialog("history")}>Back</Button><Button onClick={restoreRevision} disabled={!initial.eligible.includes(revisionPreview.template)}>Restore to draft</Button>
     <Button kind="primary" onClick={()=>setDialog("rollback")} disabled={revisionId===publication?.pointer||!initial.eligible.includes(revisionPreview.template)}>Roll back publication</Button></div></>}
   {dialog==="rollback"&&<><h2>Confirm rollback</h2><p>Restore this earlier published version? Visitors will see it if the new design is active. Your draft stays unchanged.</p>
    <div className="we-row"><Button onClick={()=>setDialog("history")} disabled={busy}>Cancel</Button>
     <Button kind="primary" onClick={()=>void rollback()} disabled={busy}>Confirm rollback</Button></div></>}
   {dialog==="conflict"&&<><h2>Another editor saved changes</h2><p>Review the saved version before choosing. Both versions remain available in this session through Undo. Download either copy for a backup.</p>
    <p>Saved draft version {remote?.version} · {remote?.document.pages.length} pages · {remote&&label(remote.document.template)}</p>
    <p>Saved homepage heading: {remote?.document.pages.find(p=>p.kind==="home")?.sections.find(s=>s.type==="hero")?.heading||"Not set"}</p>
    <div className="we-row"><Button onClick={()=>downloadDraft(doc,"local-draft")}>Download my draft</Button>
     <Button onClick={()=>{if(remote)downloadDraft(remote.document,"saved-draft");}}>Download saved draft</Button></div>
    <div className="we-row"><Button onClick={()=>setDialog(null)}>Cancel</Button>
     <Button onClick={()=>resolveConflict(false)}>Use saved draft</Button>
     <Button kind="primary" onClick={()=>{if(window.confirm("Save your local changes over the reviewed saved draft?"))resolveConflict(true);}}>Keep my changes</Button></div></>}
  </div></div>}
  {mediaTarget&&<div className="we-modal-backdrop"><div className="we-modal" role="dialog" aria-modal="true" aria-label="Media library">
   <div className="we-modal-header"><h2>Media library</h2><Button onClick={()=>setMediaTarget(null)}>Close</Button></div>
   <p>Select {mediaTarget==="logo"?"one logo":"images"} from your workspace or upload an image.</p>
   <div className="we-media-grid">{assets.map(a=><button type="button" key={a.id} className={selectedMedia.includes(a.id)?"selected":""}
    onClick={()=>setSelectedMedia(ids=>mediaTarget==="logo"||section?.type==="hero"?[a.id]:ids.includes(a.id)?ids.filter(id=>id!==a.id):[...ids,a.id])}>
    <img src={a.src} alt={a.alt}/><span>{a.alt}</span></button>)}</div>
   {!assets.length&&<p>No images yet.</p>}
   <label className="we-field">Upload image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setUploadFile(e.target.files?.[0]??null)}/></label>
   <Field label="Image description" value={uploadAlt} max={500} onChange={setUploadAlt}/>
   <div className="we-row"><Button onClick={upload} disabled={!uploadFile||!uploadAlt.trim()||pending}>Upload image</Button>
    <Button kind="primary" onClick={applyMedia}>Use selection</Button></div>
  </div></div>}
 </div>;
}
