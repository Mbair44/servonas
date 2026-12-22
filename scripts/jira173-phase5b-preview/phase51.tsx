import React from "react";
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {TechnicianAssignmentSheet} from "../../apps/mobile/components/technician-assignment-sheet";
import {palettes} from "../../apps/mobile/lib/theme";
const params=new URLSearchParams(location.search),c=params.get("mode")==="dark"?palettes.dark:palettes.light;
document.body.style.backgroundColor=c.background;
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
function App(){return <QueryClientProvider client={client}><div style={{padding:22,color:c.navy}}>
  <div style={{fontSize:14,color:c.muted}}>BOOKING #240</div><h2>Desert School Fair</h2><p>Rental operations</p>
  <div style={{padding:18,border:"1px solid "+c.border,borderRadius:18,background:c.card}}>Delivery · Alex Morgan</div>
  <div style={{padding:18,border:"1px solid "+c.border,borderRadius:18,background:c.card,marginTop:10}}>Pickup · Unassigned</div>
</div><TechnicianAssignmentSheet entry={{jobId:"10000000-0000-4000-8000-000000000010",target:params.get("target")==="both"?"both":params.get("target")==="delivery"?"delivery":"pickup"}} businessId="10000000-0000-4000-8000-000000000030" userId="10000000-0000-4000-8000-000000000040" onClose={()=>undefined}/></QueryClientProvider>;}
createRoot(document.getElementById("root")!).render(<App/>);
