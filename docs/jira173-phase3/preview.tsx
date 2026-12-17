import React from "react";
import {createRoot} from "react-dom/client";
import {ThemeProvider,useAppTheme} from "../../apps/mobile/components/theme-provider";
import {Screen,AppHeader,Metric,EmptyState,LoadingState,ErrorState} from "../../apps/mobile/components/mobile-ui";
import {Card,SectionHeader,ListRow,StatusIndicator,ButtonAction} from "../../apps/mobile/components/foundation-ui";
import {MobileTabBar} from "../../apps/mobile/components/mobile-tab-bar";
import {destinations} from "../../apps/mobile/lib/destinations";
const query=new URLSearchParams(location.search),before=query.has("before");
const workspace={id:"preview",displayName:"Desert Events",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard","financial_dashboard"]} as const;
function Preview(){const {colors}=useAppTheme();return <div style={{display:"flex",flexDirection:"column",height:"100vh",background:colors.background}}>
 <div style={{display:"flex",flexDirection:"column",flex:1,overflow:"hidden",fontSize:query.has("large")?"125%":"100%"}}>
 <Screen><AppHeader title="Home" subtitle="Desert Events" onSettings={()=>{}}/>
 <div style={{display:"flex",gap:12}}><Metric value={8} label="Today's jobs" accent/><Metric value={3} label="Upcoming"/></div>
 {before?<EmptyState title="No alerts" detail="Your workspace is up to date."/>:<>
 <SectionHeader title="Workspace activity"/><Card><StatusIndicator label="Confirmed" tone="success"/><ListRow title="Delivery scheduled" detail="Today · 10:30 AM"/><ButtonAction label="View details" onPress={()=>{}}/></Card>
 </>}
 {query.has("states")&&<><LoadingState/><ErrorState message="Check your connection." onRetry={()=>{}}/></>}
 </Screen></div>
 {!before&&<MobileTabBar tabs={destinations(workspace as any,"office")} active="home" onSelect={()=>{}}/>}
 </div>;}
createRoot(document.getElementById("root")!).render(<ThemeProvider><Preview/></ThemeProvider>);
