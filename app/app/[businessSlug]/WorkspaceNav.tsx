"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect,useMemo,useState} from "react";
import {CustomerActionIcon,type CustomerActionIconName} from "@/components/CustomerActionIcon";
import {activeNavigationGroup,parseExpandedGroups,routeIsActive,SIDEBAR_GROUPS_STORAGE_KEY,visibleNavigation,workspaceNavigation} from "@/lib/workspaceNavigation";

export function WorkspaceNav({slug,name,poolService=false,industry}:{slug:string;name:string;poolService?:boolean;industry?:string|null}){
 const base=`/app/${slug}`;
 const [featureAccess,setFeatureAccess]=useState<Record<string,boolean>>({});
 const pathname=usePathname(),[recruitingAllowed,setRecruitingAllowed]=useState(false),[timekeepingAllowed,setTimekeepingAllowed]=useState(false),[timecardHistory,setTimecardHistory]=useState(false),[financialAccess,setFinancialAccess]=useState(false),items=useMemo(()=>visibleNavigation(workspaceNavigation(slug,{poolService,partyRental:industry==="party_rental",recruiting:recruitingAllowed,timekeeping:timekeepingAllowed,timecards:timekeepingAllowed||timecardHistory,financialAccess})),[industry,poolService,recruitingAllowed,timekeepingAllowed,financialAccess,timecardHistory,slug]);
 const groupIds=useMemo(()=>items.filter(item=>item.children).map(item=>item.id),[items]);
 const activeGroup=activeNavigationGroup(pathname,items);
 const [expanded,setExpanded]=useState<string|null>(()=>activeGroup??null);
 const [collapsed,setCollapsed]=useState(false);
 useEffect(()=>{
  const stored=parseExpandedGroups(window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY),groupIds);
  setExpanded(activeGroup??stored[0]??null);
  setCollapsed(window.localStorage.getItem("servonas.sidebar.collapsed.v1")==="true");
 },[activeGroup,groupIds]);
 useEffect(()=>{let active=true;void fetch(`/api/recruiting/${encodeURIComponent(slug)}/access`,{cache:"no-store"}).then(response=>response.ok?response.json():{allowed:false}).then(data=>{if(active)setRecruitingAllowed(data?.allowed===true);}).catch(()=>{if(active)setRecruitingAllowed(false);});return()=>{active=false;};},[slug]);
 useEffect(()=>{let active=true;void fetch(`/api/timekeeping/${encodeURIComponent(slug)}/access`,{cache:"no-store"}).then(response=>response.ok?response.json():{allowed:false}).then(data=>{if(active){setTimekeepingAllowed(data?.allowed===true);setTimecardHistory(data?.historyVisible===true);}}).catch(()=>{if(active){setTimekeepingAllowed(false);setTimecardHistory(false);}});return()=>{active=false;};},[slug]);
 useEffect(()=>{let active=true;void fetch(`/api/workspace/${encodeURIComponent(slug)}/financial-access`,{cache:"no-store"}).then(response=>response.ok?response.json():{allowed:false}).then(data=>{if(active)setFinancialAccess(data?.allowed===true);}).catch(()=>{if(active)setFinancialAccess(false);});return()=>{active=false;};},[slug]);
 useEffect(()=>{let active=true;void fetch(`/api/workspace/${encodeURIComponent(slug)}/feature-access`,{cache:"no-store"}).then(r=>r.ok?r.json():{access:{}}).then(data=>{if(active)setFeatureAccess(data.access??{});}).catch(()=>{if(active)setFeatureAccess({});});return()=>{active=false;};},[slug]);
 const featureBadge=(id:string)=>["google-ads","meta-ads"].includes(id)&&!featureAccess.marketing_integrations?"Growth":id==="traffic-timing"&&!featureAccess.advanced_marketing_analytics?"Scale":undefined;
 const toggle=(id:string)=>{
  setExpanded(current=>{
   const next=current===id?null:id;
   window.localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY,JSON.stringify(next?[next]:[]));
   return next;
  });
 };
 const toggleSidebar=()=>{
  setCollapsed(current=>{
   const next=!current;
   window.localStorage.setItem("servonas.sidebar.collapsed.v1",String(next));
   return next;
  });
 };
 const closeMobileNavigation=()=>{if(!window.matchMedia("(max-width: 900px)").matches)return;setCollapsed(true);window.localStorage.setItem("servonas.sidebar.collapsed.v1","true");};
 const renderLabel=(label:string,icon?:string)=><>{icon&&<span className="workspace-nav-icon" aria-hidden="true"><CustomerActionIcon name={icon as CustomerActionIconName}/></span>}<span>{label}</span></>;
 return <aside className={`epic3-sidebar${collapsed?" collapsed":""}`}><div className="workspace-nav-header"><Link href={base} className="epic3-brand" onClick={closeMobileNavigation}><img src="/servonas-logo-light.svg" alt="Servonas"/></Link><button type="button" className="workspace-sidebar-control" onClick={toggleSidebar} aria-expanded={!collapsed} aria-label={collapsed?"Open workspace navigation":"Close workspace navigation"} title={collapsed?"Open navigation":"Close navigation"}>{collapsed?"›":"‹"}</button></div><small className="workspace-context">{name}</small><nav aria-label="Workspace navigation">
  {items.map(item=>{
   if(item.children){
    const open=expanded===item.id;
    const parentActive=activeGroup===item.id;
    return <div className={`workspace-nav-group${parentActive?" active":""}`} key={item.id}>
     <button type="button" className="workspace-nav-toggle" aria-expanded={open} aria-controls={`workspace-nav-${item.id}`} onClick={()=>toggle(item.id)}><span className="workspace-nav-toggle-label">{renderLabel(item.label,item.icon)}</span><i aria-hidden="true">⌄</i></button>
     <div id={`workspace-nav-${item.id}`} className="workspace-nav-children" hidden={!open}>
      {item.children.map(child=>{
       const active=activeGroup===item.id&&routeIsActive(pathname,child);
       return child.disabled?<span className="workspace-nav-disabled" aria-disabled="true" key={child.id}><span>{child.label}</span>{child.badge&&<em>{child.badge}</em>}</span>:
        <Link href={child.href!} onClick={closeMobileNavigation} aria-current={active?"page":undefined} className={active?"active":undefined} key={child.id}>{child.label}{(child.badge||featureBadge(child.id))&&<em>{child.badge||featureBadge(child.id)}</em>}</Link>;
      })}
     </div>
    </div>;
   }
   const active=routeIsActive(pathname,item);
   return <Link className={active?"active":undefined} aria-current={active?"page":undefined} href={item.href!} onClick={closeMobileNavigation} key={item.id}>{renderLabel(item.label,item.icon)} </Link>;
  })}
 </nav></aside>
}
