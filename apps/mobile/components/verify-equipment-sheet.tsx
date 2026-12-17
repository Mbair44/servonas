import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { RentalReturnContext, RentalReturnItemReport } from "../../../packages/shared/src/mobile-api/rentalReturn";

type Props = {
  visible: boolean;
  context: RentalReturnContext | null;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (items?: RentalReturnItemReport[]) => void;
};

/** The server gate controls availability. Existing completion guards still apply. */
export function VerifyEquipmentSheet({visible, context, busy = false, error, onCancel, onConfirm}: Props) {
  const [reporting, setReporting] = useState(false);
  const [values, setValues] = useState<Record<string, {returned: string; damaged: string; missing: string}>>({});
  useEffect(() => {
    if (visible && context) {
      setReporting(false);
      setValues(Object.fromEntries(context.manifest.map(item => [item.key, {
        returned: String(item.quantity), damaged: "0", missing: "0",
      }])));
    }
  }, [visible, context]);
  if (!context) return null;
  const report = context.manifest.map(item => {
    const value = values[item.key];
    const number = (text: string | undefined) => text && /^\d+$/.test(text) ? Number(text) : NaN;
    return {key: item.key, returned: number(value?.returned), damaged: number(value?.damaged), missing: number(value?.missing)};
  });
  const valid = report.every((row, index) => [row.returned,row.damaged,row.missing].every(Number.isSafeInteger)
    && row.returned + row.damaged + row.missing === context.manifest[index].quantity)
    && report.some(row => row.damaged > 0 || row.missing > 0);
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
    <View style={styles.overlay}>
      <Pressable accessibilityLabel="Cancel" onPress={onCancel} style={styles.backdrop}/>
      <View style={styles.sheet}>
        <View style={styles.handle}/>
        <Text accessibilityRole="header" style={styles.title}>{reporting ? "Report missing or damaged items" : "Verify equipment returned"}</Text>
        <Text style={styles.subtitle}>{reporting ? "Enter quantities for each item. Equipment remains reserved for review." : "Confirm that all equipment listed below has physically returned."}</Text>
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {context.manifest.map(item => <View key={item.key} style={styles.row}>
            <Text style={styles.item}>{item.quantity} × {item.name}</Text>
            {reporting && <View style={styles.fields}>{(["returned","damaged","missing"] as const).map(field =>
              <View key={field} style={styles.field}><Text style={styles.label}>{field}</Text>
                <TextInput accessibilityLabel={`${item.name} ${field}`} keyboardType="number-pad" style={styles.input}
                  value={values[item.key]?.[field] ?? ""} onChangeText={value => setValues(current => ({
                    ...current, [item.key]: {...current[item.key], [field]: value},
                  }))}/>
              </View>)}</View>}
          </View>)}
        </ScrollView>
        {context.hasException && !context.returned && <Text style={styles.error}>A previous exception requires office review before bulk confirmation.</Text>}
        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={busy || (context.returned && reporting) || (!reporting && context.hasException) || !context.manifest.length || (reporting && !valid)}
          onPress={() => onConfirm(reporting ? report : undefined)} style={[styles.primary,(busy || (reporting && !valid)) && styles.disabled]}>
          <Text style={styles.primaryText}>{busy ? "Saving…" : reporting ? "Submit item report" : "Confirm & Complete Job"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setReporting(!reporting)} style={styles.secondary}>
          <Text style={styles.secondaryText}>{reporting ? "Back to confirmation" : "Report Missing or Damaged Items"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.secondary}><Text style={styles.cancel}>Cancel</Text></Pressable>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay:{flex:1,justifyContent:"flex-end",backgroundColor:"rgba(15,23,42,0.46)"},
  backdrop:{position:"absolute",top:0,right:0,bottom:0,left:0},
  sheet:{backgroundColor:"#fff",borderTopLeftRadius:24,borderTopRightRadius:24,paddingHorizontal:22,paddingTop:12,paddingBottom:30,maxHeight:"88%"},
  handle:{width:38,height:4,borderRadius:3,backgroundColor:"#cbd5e1",alignSelf:"center",marginBottom:19},
  title:{fontSize:24,fontWeight:"700",color:"#13243a"},
  subtitle:{fontSize:15,lineHeight:21,color:"#52657a",marginTop:7,marginBottom:14},
  list:{flexGrow:0,marginBottom:16},
  row:{borderBottomWidth:1,borderColor:"#e2e8f0",paddingVertical:13},
  item:{fontSize:16,fontWeight:"600",color:"#13243a"},
  fields:{flexDirection:"row",gap:9,marginTop:10},
  field:{flex:1},label:{fontSize:12,color:"#52657a",textTransform:"capitalize"},
  input:{borderWidth:1,borderColor:"#cbd5e1",borderRadius:8,padding:8,color:"#13243a"},
  primary:{backgroundColor:"#2164d6",borderRadius:12,minHeight:52,alignItems:"center",justifyContent:"center",paddingHorizontal:10},
  primaryText:{color:"#fff",fontSize:16,fontWeight:"700"},
  secondary:{minHeight:42,alignItems:"center",justifyContent:"center"},
  secondaryText:{color:"#2164d6",fontSize:14,fontWeight:"600"},cancel:{color:"#52657a",fontSize:15},
  disabled:{opacity:0.5},error:{color:"#b42318",marginBottom:8},
});
