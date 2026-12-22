import React from "react";
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import Messages from "../../apps/mobile/app/(office)/messages/[businessId]";
import {MobileTabBar} from "../../apps/mobile/components/mobile-tab-bar";
import JobMessage from "../../apps/mobile/app/(protected)/job-message/[businessId]/[jobId]";
const job=new URLSearchParams(location.search).get("screen")==="job";
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><div style={{height:"100vh",display:"flex",flexDirection:"column",background:new URLSearchParams(location.search).get("mode")==="dark"?"#101722":"#f5f7fb"}}>{job?<JobMessage/>:<><Messages/><MobileTabBar active="messages" unreadCount={2} onSelect={()=>{}} tabs={[{id:"home",label:"Home",symbol:"",available:true},{id:"bookings",label:"Bookings",symbol:"",available:true},{id:"messages",label:"Messages",symbol:"",available:true},{id:"team",label:"Team",symbol:"",available:false},{id:"more",label:"More",symbol:"",available:true}]}/></>}</div></QueryClientProvider>);
