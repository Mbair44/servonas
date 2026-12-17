import {StyleSheet} from "react-native";
import {useState} from "react";
import {Modal,Pressable,Text,TextInput,View,type TextInputProps,type ViewStyle} from "react-native";
import {createThemedStyles,useAppTheme} from "./theme-provider";
import {tokens} from "../lib/theme";

export function ButtonAction({label,onPress,disabled=false,secondary=false}:{label:string;onPress:()=>void;disabled?:boolean;secondary?:boolean}){
 const s=useStyles();
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[s.button,secondary&&s.secondary,disabled&&s.disabled,pressed&&s.pressed]}><Text style={[s.buttonText,secondary&&s.secondaryText]}>{label}</Text></Pressable>;
}
export function Card({children,style}:{children:React.ReactNode;style?:ViewStyle}){const s=useStyles();return <View style={[s.card,style]}>{children}</View>;}
export function SectionHeader({title}:{title:string}){const s=useStyles();return <Text accessibilityRole="header" style={s.section}>{title}</Text>;}
export function ListRow({title,detail,onPress}:{title:string;detail?:string;onPress?:()=>void}){const s=useStyles();const content=<><View style={s.copy}><Text style={s.rowTitle}>{title}</Text>{detail&&<Text style={s.detail}>{detail}</Text>}</View>{onPress&&<Text style={s.detail}>›</Text>}</>;return onPress?<Pressable accessibilityRole="button" onPress={onPress} style={s.row}>{content}</Pressable>:<View style={s.row}>{content}</View>;}
export function FormField({label,...props}:TextInputProps&{label:string}){const s=useStyles(),{colors}=useAppTheme();const [focused,setFocused]=useState(false);return <View style={s.field}><Text style={s.rowTitle}>{label}</Text><TextInput {...props} accessibilityLabel={label} placeholderTextColor={colors.muted} onFocus={e=>{setFocused(true);props.onFocus?.(e);}} onBlur={e=>{setFocused(false);props.onBlur?.(e);}} style={[s.input,focused&&s.focused,props.style]}/></View>;}
export function StatusIndicator({label,tone="neutral"}:{label:string;tone?:"neutral"|"success"|"warning"|"danger"}){const s=useStyles(),{colors:c}=useAppTheme();const pair={neutral:[c.softBlue,c.blue],success:[c.successSurface,c.success],warning:[c.warningSurface,c.warning],danger:[c.dangerSurface,c.danger]}[tone];return <View style={[s.pill,{backgroundColor:pair[0]}]}><Text style={[s.pillText,{color:pair[1]}]}>{label}</Text></View>;}
export function BottomSheet({visible,onClose,title,children}:{visible:boolean;onClose:()=>void;title:string;children:React.ReactNode}){const s=useStyles();return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={s.overlay}><Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={onClose} style={s.backdrop}/><View accessibilityViewIsModal style={s.sheet}><View style={s.handle}/><SectionHeader title={title}/>{children}<ButtonAction label="Close" secondary onPress={onClose}/></View></View></Modal>;}
export function ConfirmationDialog({visible,title,detail,onCancel,onConfirm,confirmLabel="Confirm"}:{visible:boolean;title:string;detail:string;onCancel:()=>void;onConfirm:()=>void;confirmLabel?:string}){const s=useStyles();return <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}><View style={s.center}><View accessibilityViewIsModal style={s.dialog}><SectionHeader title={title}/><Text style={s.detail}>{detail}</Text><ButtonAction label={confirmLabel} onPress={onConfirm}/><ButtonAction label="Cancel" secondary onPress={onCancel}/></View></View></Modal>;}
const useStyles=createThemedStyles(c=>StyleSheet.create({
 button:{minHeight:tokens.target.min,justifyContent:"center",alignItems:"center",paddingHorizontal:16,paddingVertical:10,borderRadius:tokens.radius.field,backgroundColor:c.blue},
 secondary:{backgroundColor:c.card,borderWidth:1,borderColor:c.border},buttonText:{fontSize:16,fontWeight:"700",color:c.onPrimary},secondaryText:{color:c.blue},disabled:{opacity:.5},pressed:{opacity:.75},
 card:{backgroundColor:c.card,borderWidth:1,borderColor:c.border,borderRadius:tokens.radius.card,padding:16,gap:12},
 section:{fontSize:tokens.type.section,fontWeight:"700",color:c.navy},row:{minHeight:tokens.target.min,flexDirection:"row",alignItems:"center",gap:12,paddingVertical:10,borderBottomWidth:1,borderColor:c.border},copy:{flex:1},rowTitle:{fontSize:16,fontWeight:"600",color:c.navy},detail:{fontSize:15,color:c.muted},
 field:{gap:6},input:{minHeight:tokens.target.min,borderWidth:1,borderColor:c.border,borderRadius:tokens.radius.field,paddingHorizontal:12,color:c.navy,backgroundColor:c.card,fontSize:16},focused:{borderColor:c.blue},
 pill:{alignSelf:"flex-start",borderRadius:tokens.radius.pill,paddingHorizontal:10,paddingVertical:5},pillText:{fontSize:12,fontWeight:"700"},
 handle:{alignSelf:"center",width:36,height:4,borderRadius:4,backgroundColor:c.border},overlay:{flex:1,justifyContent:"flex-end",backgroundColor:"rgba(0,0,0,0.45)"},backdrop:{flex:1},sheet:{backgroundColor:c.card,borderTopLeftRadius:tokens.radius.sheet,borderTopRightRadius:tokens.radius.sheet,padding:24,paddingBottom:36,gap:16,elevation:tokens.elevation.sheet},
 center:{flex:1,justifyContent:"center",padding:24,backgroundColor:"rgba(0,0,0,0.45)"},dialog:{backgroundColor:c.card,borderRadius:tokens.radius.card,padding:24,gap:16,elevation:tokens.elevation.sheet}
}));
