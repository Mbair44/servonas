import {useState} from "react";
import {Pressable,StyleSheet,Text,TextInput,View,useWindowDimensions} from "react-native";
import {operationalPaymentIndicator,nextRentalAction,type JobDetailData,type MobileRentalDetail} from "@servonas/shared";
import {rentalActionLabel} from "../lib/rental-action-labels";
import {bookingStatusLabel} from "../lib/presentation";
import {bookingListLabel,bookingWindowLabel,rentalPeriodLabel} from "../lib/booking-list-state";
import {BookingBadge,bookingTone} from "./booking-list-card";
import {DashboardIcon} from "./dashboard-ui";
import {RentalManifest} from "./rental-manifest";
import {createThemedStyles,useAppTheme} from "./theme-provider";

export function RentalWorkspace({detail,assigned,manifest,instructions,onContact,onMessage,onMap,onOperation,primaryOperationId,onChecklist,onAssign}:{detail:MobileRentalDetail;assigned:boolean;
 manifest?:JobDetailData["rentalManifest"];instructions?:string|null;onContact:(url:string)=>void;onMessage?:()=>void;onMap:(address:string)=>void;
 onAssign?:(type:"delivery"|"pickup")=>void;
 onOperation?:(op:MobileRentalDetail["operations"][number])=>void;primaryOperationId?:string;
 onChecklist?:(id:string,input:{key:string;quantity:number;damaged:number;notes:string})=>void}){
  const s=useStyles(),{colors:c}=useAppTheme(),{width,fontScale}=useWindowDimensions(),[equipmentOpen,setEquipmentOpen]=useState(false),[checklist,setChecklist]=useState<string|null>(null);
  const compact=width/fontScale<340;
  const money=(cents:number|null)=>cents===null?"Unavailable":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
  const schedule=detail.startsAt?rentalPeriodLabel(detail.startsAt,detail.endsAt,detail.timezone):detail.legacyDate??"Date unavailable";
  const hours=detail.startsAt&&detail.endsAt?Math.round((Date.parse(detail.endsAt)-Date.parse(detail.startsAt))/3600000):null;
  return <>
    <View style={s.hero}><View style={s.row}><Text style={s.eyebrow}>BOOKING #{detail.number}</Text><BookingBadge label={detail.status==="pending_payment"&&detail.financial&&["partially_paid","paid"].includes(detail.financial.status??"")?"Confirmation pending":bookingStatusLabel(detail.status)} tone={bookingTone(detail.status)}/></View>
      <Text accessibilityRole="header" style={s.title}>{detail.customer.name}</Text><View style={s.row}><DashboardIcon name="calendar" color={c.blue}/><Text style={s.body}>{schedule}</Text></View>
      {hours!==null&&hours>0?<Text style={s.muted}>Duration · {hours>=24?`${Math.floor(hours/24)}d ${hours%24}h`:`${hours}h`}</Text>:null}
      {assigned?<Text style={s.accent}>Assigned job</Text>:null}
      {!assigned&&nextRentalAction(detail.status,detail.operations)?<Text style={s.accent}>Next · {nextRentalAction(detail.status,detail.operations)!.label}</Text>:null}</View>
    <View style={s.card}><Text style={s.heading}>Customer info</Text>
      <Text style={s.body}>{detail.customer.name}</Text>
      {detail.customer.phone?<Pressable accessibilityRole="link" onPress={()=>onContact(`tel:${detail.customer.phone}`)}><Text style={s.accent}>{detail.customer.phone}</Text></Pressable>:<Text style={s.muted}>Phone number unavailable</Text>}
      {detail.address?<Pressable accessibilityRole="link" onPress={()=>onMap(detail.address!)} style={s.action}><DashboardIcon name="pin" color={c.blue}/><Text style={[s.body,s.flex]}>{detail.address}</Text><Text style={s.accent}>Navigate</Text></Pressable>:<Text style={s.muted}>Address unavailable</Text>}
      <View style={s.row}>{detail.customer.phone?<Pressable accessibilityRole="link" style={s.button} onPress={()=>onContact(`tel:${detail.customer.phone}`)}><Text style={s.accent}>Call customer</Text></Pressable>:null}
        {!assigned&&detail.customer.email?<Pressable accessibilityRole="link" style={s.button} onPress={()=>onContact(`mailto:${detail.customer.email}`)}><Text style={s.accent}>Email</Text></Pressable>:null}
        {onMessage?<Pressable accessibilityRole="button" style={s.button} onPress={onMessage}><Text style={s.accent}>Message</Text></Pressable>:null}</View>
    </View>
    {(instructions||detail.notes||detail.equipment.length||detail.packages.length||detail.accessories.length||detail.blowerRequirements?.length)?<View style={s.card}>
      <Text style={s.heading}>Instructions</Text>
      {detail.equipment.length||detail.packages.length||detail.accessories.length?<>
        <Text style={s.muted}>Rented items</Text>
        {detail.packages.map((name,index)=><Text key={`package-${index}`} style={s.body}>Package · {name}</Text>)}
        {detail.equipment.map((item,index)=><Text key={`equipment-${index}`} style={s.body}>{item.quantity} × {item.name}</Text>)}
        {detail.accessories.map((item,index)=><Text key={`accessory-${index}`} style={s.body}>{item.quantity} × {item.name}</Text>)}
      </>:null}
      {detail.blowerRequirements?.length?<><Text style={s.muted}>Blowers</Text>
        {detail.blowerRequirements.map((blower,index)=><Text key={`blower-${index}`} style={s.body}>
          {blower.quantity!==null?`${blower.quantity} × `:""}{blower.horsepower!==null?`${blower.horsepower} HP blower`:"Blower size not configured"} · {blower.name}
        </Text>)}
      </>:null}
      {instructions||detail.notes?<Text style={s.body}>{instructions||detail.notes}</Text>:null}
    </View>:null}
    <Text accessibilityRole="header" style={s.heading}>{assigned?"Assigned operations":"Rental operations"}</Text>
    {detail.operations.length?detail.operations.map(op=><View key={op.type} style={s.card}>
      <View style={compact?s.compactHeader:s.row}><View style={s.row}><DashboardIcon name={op.type} color={op.type==="delivery"?c.blue:c.purple}/><Text style={s.heading}>{bookingListLabel(op.type)}</Text></View><Text style={s.accent}>{bookingListLabel(op.status)}</Text></View>
      <Text style={s.body}>{op.scheduleConfirmed===false?"Suggested · ":""}{bookingWindowLabel(op.startsAt,op.endsAt,detail.timezone)}</Text>
      <Text style={[s.muted,!op.employees.length&&!["completed","canceled"].includes(op.status)&&{color:c.warning}]}>{op.employees.length?op.employees.join(", "): ["completed","canceled"].includes(op.status)?"No active assignment":"Unassigned"}</Text>
      {onAssign&&!(["completed","canceled"] as string[]).includes(op.status)?<Pressable accessibilityRole="button" style={s.button} onPress={()=>onAssign(op.type)}><Text style={s.accent}>{op.employees.length?"Change":"Assign"} {op.type} technician</Text></Pressable>:null}
      {onOperation&&op.assignedAction&&op.assignedAction.operationId!==primaryOperationId?<Pressable accessibilityRole="button" style={s.button} onPress={()=>onOperation(op)}><Text style={s.accent}>{rentalActionLabel(op.assignedAction.nextStatus,op.type)}</Text></Pressable>:null}
      {onChecklist&&op.checklist&&op.assignedOperationId?<><Pressable accessibilityRole="button" style={s.button} onPress={()=>setChecklist(checklist===op.assignedOperationId?null:op.assignedOperationId!)}><Text style={s.accent}>{checklist===op.assignedOperationId?"Hide checklist":`Verify ${op.type} equipment`}</Text></Pressable>
        {checklist===op.assignedOperationId?op.checklist.map(item=><ChecklistLine key={item.key} item={item} pickup={op.type==="pickup"} onSave={input=>onChecklist(op.assignedOperationId!,input)}/>):null}</>:null}
    </View>):<View style={s.card}><Text style={s.muted}>No {assigned?"assigned ":""}operations available.</Text></View>}
    <View style={s.card}><Text style={s.heading}>Equipment</Text>
      {detail.packages.map((p,i)=><Text key={i} style={s.body}>Package · {p}</Text>)}
      {detail.equipment.map((item,i)=><Text key={i} style={s.body}>{item.quantity} × {item.name}</Text>)}
      {detail.accessories.map((item,i)=><Text key={i} style={s.body}>{item.quantity} × {item.name}</Text>)}
      {!detail.equipment.length&&!detail.accessories.length&&!detail.packages.length?<Text style={s.muted}>Equipment details unavailable.</Text>:null}
      {manifest?<Pressable accessibilityRole="button" accessibilityState={{expanded:equipmentOpen}} style={s.button} onPress={()=>setEquipmentOpen(v=>!v)}><Text style={s.accent}>{equipmentOpen?"Hide manifest":"View equipment manifest"}</Text></Pressable>:null}
    </View>
    {equipmentOpen&&manifest?<RentalManifest manifest={manifest}/>:null}
    {detail.authorizationHistory?<View style={s.card}><Text style={s.heading}>Payment authorization</Text>
      {!detail.authorizationHistory.length?<Text style={s.body}>Authorization not requested</Text>:detail.authorizationHistory.map((a,i)=><View key={i}>
        <Text style={s.body}>{a.status} · {money(a.amountCents)}</Text>
        <Text style={s.muted}>Requested {new Date(a.requestedAt).toLocaleString()}</Text>
        {a.authorizedAt?<Text style={s.muted}>Authorized {new Date(a.authorizedAt).toLocaleString()}</Text>:null}
        <Text style={s.muted}>Scheduled collection {new Date(a.chargeAt).toLocaleString()}</Text>
      </View>)}</View>:null}
    <View style={s.card}><Text style={s.heading}>Payment status</Text><Text style={s.body}>{operationalPaymentIndicator(detail.operationalPaymentState)}</Text>{detail.authorizedCollection?<Text style={s.body}>Authorized cash/check collection · {new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(detail.authorizedCollection.amountCents/100)}</Text>:null}</View>
    {detail.financial&&!assigned?<View style={s.card}><View style={s.row}><Text style={[s.heading,s.flex]}>Payment summary</Text>{detail.financial.status?<BookingBadge label={bookingListLabel(detail.financial.status)} tone={bookingTone(detail.financial.status)}/>:null}</View>
      <View style={s.balance}><Text style={s.muted}>Outstanding balance</Text><Text style={s.balanceAmount}>{money(detail.financial.balanceCents)}</Text></View><Text style={s.body}>Total · {money(detail.financial.totalCents)}</Text><Text style={s.body}>Collected · {money(detail.financial.paidCents)}</Text></View>:null}
  </>;
}
function ChecklistLine({item,pickup,onSave}:{item:NonNullable<MobileRentalDetail["operations"][number]["checklist"]>[number];pickup:boolean;
 onSave:(input:{key:string;quantity:number;damaged:number;notes:string})=>void}){
 const s=useStyles(),[quantity,setQuantity]=useState(String(item.verified??0)),[damaged,setDamaged]=useState(String(item.damaged)),[notes,setNotes]=useState(item.notes);
 const q=Number(quantity),d=Number(damaged),valid=/^\d+$/.test(quantity)&&/^\d+$/.test(damaged)&&q<=item.quantity&&d<=q;
 return <View style={s.card}><Text style={s.heading}>{item.name} · {item.quantity} required</Text>
  <Text style={s.muted}>{pickup?"Collected":"Loaded"}</Text><TextInput accessibilityLabel={`${item.name} quantity`} keyboardType="number-pad" value={quantity} onChangeText={setQuantity} style={s.field}/>
  {pickup?<><Text style={s.muted}>Damaged among collected</Text><TextInput accessibilityLabel={`${item.name} damaged`} keyboardType="number-pad" value={damaged} onChangeText={setDamaged} style={s.field}/>
   <TextInput accessibilityLabel={`${item.name} pickup notes`} placeholder="Missing or damaged notes" value={notes} onChangeText={setNotes} maxLength={1000} style={s.field}/></>:null}
  <Pressable accessibilityRole="button" disabled={!valid} style={[s.button,!valid&&{opacity:.55}]} onPress={()=>onSave({key:item.key,quantity:q,damaged:pickup?d:0,notes:pickup?notes:""})}><Text style={s.accent}>Save verification</Text></Pressable>
 </View>;
}
export function RentalPrimaryAction({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){
  const s=useStyles();return <View style={s.footer}><Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.primary,disabled&&{opacity:.55}]}><Text style={s.primaryText}>{label}</Text></Pressable></View>;
}
const useStyles=createThemedStyles(c=>StyleSheet.create({
  hero:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:20,padding:14,gap:6},card:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:18,padding:13,gap:7},
  row:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8},flex:{flex:1,minWidth:90},title:{fontSize:26,fontWeight:"800",color:c.navy},
  compactHeader:{gap:4,alignItems:"flex-start"},
  field:{borderWidth:1,borderColor:c.border,borderRadius:10,minHeight:44,paddingHorizontal:10,color:c.navy,backgroundColor:c.card},
  eyebrow:{fontSize:13,fontWeight:"800",color:c.muted},heading:{fontSize:19,fontWeight:"700",color:c.navy},body:{fontSize:16,color:c.navy},muted:{fontSize:14,color:c.muted},accent:{fontSize:15,fontWeight:"700",color:c.blue},
  action:{flexDirection:"row",alignItems:"center",gap:8,minHeight:48},button:{minHeight:48,justifyContent:"center",paddingHorizontal:12,backgroundColor:c.softBlue,borderRadius:12},
  balance:{backgroundColor:c.softBlue,borderRadius:12,padding:12,gap:3},balanceAmount:{fontSize:24,fontWeight:"800",color:c.navy},
  footer:{flexShrink:0,backgroundColor:c.card,borderTopWidth:1,borderColor:c.border,paddingHorizontal:20,paddingVertical:10},primary:{minHeight:48,paddingVertical:12,paddingHorizontal:16,backgroundColor:c.primarySurface,borderRadius:14,alignItems:"center",justifyContent:"center"},primaryText:{fontSize:16,fontWeight:"700",textAlign:"center",flexShrink:1,color:c.onPrimarySurface}
}));
