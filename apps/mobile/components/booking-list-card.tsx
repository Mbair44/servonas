import {Pressable,StyleSheet,Text,View} from "react-native";
import {nextRentalAction,type BookingListItem} from "@servonas/shared";
import {DashboardIcon} from "./dashboard-ui";
import {createThemedStyles,useAppTheme} from "./theme-provider";
import {bookingListLabel,bookingLocalDate,bookingWindowLabel} from "../lib/booking-list-state";
import {bookingStatusLabel} from "../lib/presentation";

export function bookingTone(status:string):"success"|"warning"|"neutral"|"danger"|"blue"{
  if(["confirmed","paid"].includes(status))return "success";
  if(["pending_payment","pending","unpaid","partially_paid"].includes(status))return "warning";
  if(["cancelled","canceled","failed"].includes(status))return "danger";
  return "neutral";
}
export function BookingBadge({label,tone}:{label:string;tone:ReturnType<typeof bookingTone>}){
  const s=useStyles(),{colors:c}=useAppTheme();
  const color=tone==="success"?c.success:tone==="warning"?c.warning:tone==="danger"?c.danger:tone==="blue"?c.blue:c.muted;
  const bg=tone==="success"?c.successSurface:tone==="warning"?c.warningSurface:tone==="danger"?c.dangerSurface:tone==="blue"?c.softBlue:c.background;
  return <View style={[s.badge,{backgroundColor:bg}]}><Text style={[s.badgeText,{color}]}>{label}</Text></View>;
}
export function nextBookingAction(item:BookingListItem){return nextRentalAction(item.status,item.operations)?.label??null;}
export function BookingListCard({item,timezone,onPress,onAssign}:{item:BookingListItem;timezone:string;onPress:()=>void;onAssign?:(type:"delivery"|"pickup")=>void}){
  const s=useStyles(),{colors:c}=useAppTheme(),next=nextBookingAction(item);
  return <Pressable accessibilityRole="button" accessibilityLabel={"Open booking "+item.number+" for "+(item.customer??"customer")} onPress={onPress} style={({pressed})=>[s.card,pressed&&{opacity:.75}]}>
    <View style={s.row}><View style={s.grow}><Text style={s.name}>{item.customer??"Customer unavailable"}</Text><Text style={s.muted}>#{item.number}</Text></View><BookingBadge label={item.status==="pending_payment"&&["partially_paid","paid"].includes(item.payment??"")?"Confirmation pending":bookingStatusLabel(item.status)} tone={bookingTone(item.status)}/></View>
    {item.custodyException?<Text style={[s.muted,{color:c.warning}]}>Outstanding custody · {bookingWindowLabel(item.startsAt,item.endsAt,timezone)}</Text>:null}
    {item.product?<Text style={s.product}>{item.product}{item.additionalProducts?" · +"+item.additionalProducts+" more":""}</Text>:null}
    {item.endsAt&&bookingLocalDate(item.startsAt,timezone)!==bookingLocalDate(item.endsAt,timezone)?<Text style={s.muted}>Multi-day rental · {bookingWindowLabel(item.startsAt,item.endsAt,timezone)}</Text>:null}
    {item.payment?<View style={s.badgeRow}><BookingBadge label={bookingListLabel(item.payment)} tone={bookingTone(item.payment)}/></View>:null}
    {item.operations.map(op=><View key={op.type} style={s.operation}>
      <DashboardIcon name={op.type} color={op.type==="delivery"?c.blue:c.purple} size={19}/>
      <View style={s.grow}><Text style={[s.opTitle,{color:op.type==="delivery"?c.blue:c.purple}]}>{bookingListLabel(op.type)} · {bookingListLabel(op.status)}</Text>
        <Text style={s.muted}>{op.scheduleConfirmed===false?"Suggested · ":""}{bookingWindowLabel(op.startsAt,op.endsAt,timezone)}</Text>
        {onAssign&&!(["completed","canceled"] as string[]).includes(op.status)?<Pressable accessibilityRole="button" style={s.assign} onPress={e=>{e.stopPropagation();onAssign(op.type);}}><Text style={s.next}>{op.employees.length?"Change":"Assign"} {op.type} technician</Text></Pressable>:null}
        {op.employees.length?<Text style={s.muted}>{op.employees.join(", ")}</Text>:!["completed","canceled"].includes(op.status)?<Text style={[s.muted,{color:c.warning}]}>Unassigned</Text>:null}
      </View>
    </View>)}
    {next?<Pressable accessibilityRole="button" style={s.footer} onPress={e=>{e.stopPropagation();const action=nextRentalAction(item.status,item.operations);if(onAssign&&action&&next.startsWith("Review"))onAssign(action.type);else onPress();}}><Text style={s.next}>Next · {next}</Text><DashboardIcon name="chevron" color={c.blue} size={17}/></Pressable>:null}
  </Pressable>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
  card:{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:20,padding:12,gap:5},
  row:{flexDirection:"row",alignItems:"flex-start",gap:8,flexWrap:"wrap"},grow:{flex:1,minWidth:100},
  name:{fontSize:17,fontWeight:"700",color:c.navy},muted:{fontSize:14,color:c.muted,lineHeight:18},
  product:{fontSize:16,fontWeight:"600",color:c.navy},badge:{borderRadius:30,paddingHorizontal:10,paddingVertical:5,alignSelf:"flex-start"},
  badgeText:{fontSize:13,fontWeight:"700"},badgeRow:{flexDirection:"row"},
  operation:{flexDirection:"row",alignItems:"flex-start",gap:8},opTitle:{fontSize:14,fontWeight:"700"},
  footer:{borderTopWidth:1,borderColor:c.border,paddingTop:9,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},
  assign:{minHeight:44,justifyContent:"center"},next:{fontSize:14,fontWeight:"700",color:c.blue},
}));
