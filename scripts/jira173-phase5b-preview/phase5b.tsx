import React from "react";
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import Bookings from "../../apps/mobile/app/(office)/bookings/[businessId]/index";
import {MobileTabBar} from "../../apps/mobile/components/mobile-tab-bar";
import {useAppTheme} from "../../apps/mobile/components/theme-provider";
import {destinations} from "../../apps/mobile/lib/destinations";
import {useNavigation} from "../../apps/mobile/components/navigation-provider";
function Preview(){
  const {colors}=useAppTheme(),{workspace}=useNavigation();
  return <div style={{height:"100dvh",display:"flex",flexDirection:"column",background:colors.background}}>
    <Bookings/><MobileTabBar tabs={destinations(workspace!,"office")} active="bookings" onSelect={()=>undefined}/>
  </div>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Preview/></QueryClientProvider>);
