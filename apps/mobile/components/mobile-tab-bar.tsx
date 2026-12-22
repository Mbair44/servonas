import {StyleSheet,View,Text,Pressable,useWindowDimensions} from "react-native";
import type {Destination,TabId} from "../lib/destinations";
import {DashboardIcon} from "./dashboard-ui";
import {createThemedStyles,useAppTheme} from "./theme-provider";
export function MobileTabBar({tabs,active,onSelect,unreadCount=0}:{tabs:Destination[];active:TabId|null;onSelect:(id:TabId)=>void;unreadCount?:number}){
 const s=useStyles(),{colors}=useAppTheme(),{width,fontScale}=useWindowDimensions();
 const compact=width/fontScale<340;
 return <View style={s.bar} accessibilityRole="tablist">{tabs.map(tab=><Pressable key={tab.id} accessibilityRole="tab" accessibilityLabel={tab.id==="messages"&&unreadCount>0?`${tab.label}, ${unreadCount} unread conversations`:tab.label} accessibilityState={{selected:active===tab.id,disabled:!tab.available}} disabled={!tab.available} onPress={()=>onSelect(tab.id)} style={[s.tab,!tab.available&&s.disabled]}>
 <View style={[s.icon,active===tab.id&&s.selected]}>{tab.id==="messages"&&unreadCount>0?<View style={s.count}><Text style={s.countText}>{unreadCount>99?"99+":unreadCount}</Text></View>:null}<DashboardIcon name={tab.id} color={active===tab.id?colors.blue:colors.tabInactive} size={23}/></View>{(!compact||active===tab.id)&&<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.label,active===tab.id&&s.active]}>{tab.label}</Text>}
 </Pressable>)}</View>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 count:{position:"absolute",right:-8,top:-5,zIndex:2,backgroundColor:"#B42318",borderRadius:12,minWidth:18,alignItems:"center",paddingHorizontal:3},countText:{color:"#fff",fontSize:10,fontWeight:"800"},
 bar:{flexDirection:"row",backgroundColor:c.card,borderTopWidth:1,borderColor:c.border,paddingHorizontal:4,paddingTop:6,paddingBottom:6},
 tab:{flex:1,minWidth:0,minHeight:52,alignItems:"center",justifyContent:"center",gap:2},icon:{minWidth:38,minHeight:30,alignItems:"center",justifyContent:"center",borderRadius:12},
 selected:{backgroundColor:c.softBlue},disabled:{opacity:.55},symbol:{fontSize:22,color:c.muted,fontWeight:"700"},
 label:{fontSize:12,textAlign:"center",color:c.tabInactive,fontWeight:"600"},active:{color:c.blue}
}));
