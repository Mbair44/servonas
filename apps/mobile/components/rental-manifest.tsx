import {StyleSheet} from "react-native";
import {createThemedStyles} from "./theme-provider";
import {Text,View} from "react-native";
import type {JobDetailData} from "@servonas/shared";


type Manifest=NonNullable<JobDetailData["rentalManifest"]>;
export function RentalManifest({manifest}:{manifest:Manifest}){
 const styles=useStyles();

 if(manifest.status==="unavailable")return <View style={styles.section}><Text style={styles.label}>Rental equipment</Text><Text style={styles.text}>Equipment details are unavailable. Confirm requirements with dispatch.</Text></View>;
 const electrical=manifest.electrical;
 const powerLabels={available:"Customer reports suitable power available",unsure:"Customer unsure about power",generator:"Customer requested a generator",unreported:"Customer power availability not provided"};
 const generatorLabels={approved:"Generator coverage approved",unverified:"Generator coverage unverified",not_requested:"Generator not requested"};
 return <>
  <View style={styles.section}>
   <Text style={styles.label}>Accepted rentals</Text>
   {manifest.rentals.map((item,index)=><View key={index}>
    <Text style={styles.text}>{item.name} × {item.quantity}</Text>
    {item.resources.map((resource,i)=><Text key={i} style={styles.muted}>Physical requirement · {resource.name} × {resource.quantity}</Text>)}
   </View>)}
  </View>
  <View style={styles.section}>
   <Text style={styles.label}>Delivery equipment</Text>
   {manifest.collection.map((item,index)=><Text key={index} style={styles.text}>{item.name} × {item.quantity}</Text>)}
  </View>
  {electrical?<View style={styles.section}>
   <Text style={styles.label}>Delivery electrical requirements</Text>
   {electrical.requirements.map((item,index)=><View key={index}>
    <Text style={styles.text}>{item.name} × {item.quantity}</Text>
    <Text style={styles.muted}>{item.outlets===null?"Outlet requirement unverified":item.outlets+" outlet(s) required"}</Text>
    <Text style={styles.muted}>{item.state==="unknown"?"Power requirement unknown":item.deviceCount===null?"Device load specifications unverified":item.deviceCount+" device(s)"+(item.loadSpecified?"":" · load specifications unverified")}</Text>
    {item.instructions?<Text style={styles.text}>{item.instructions}</Text>:null}
   </View>)}
   <Text style={styles.text}>{powerLabels[electrical.powerAnswer]}</Text>
   <Text style={styles.text}>{generatorLabels[electrical.generatorStatus]}</Text>
   {electrical.generators.map((item,index)=><Text key={index} style={styles.text}>Generator included · {item.name} × {item.quantity}</Text>)}
   {electrical.officeReview?<Text style={styles.text}>Office electrical review required.</Text>:null}
  </View>:null}
  <View style={styles.section}>
   <Text style={styles.label}>Pickup collection</Text>
   {manifest.collection.map((item,index)=><Text key={index} style={styles.text}>{item.name} × {item.quantity}</Text>)}
  </View>
 </>;
}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({
 section:{backgroundColor:colors.card,borderRadius:16,borderWidth:1,borderColor:colors.border,padding:17,gap:7},
 label:{fontSize:13,fontWeight:"800" as const,letterSpacing:.6,textTransform:"uppercase",color:colors.muted},
 text:{fontSize:16,lineHeight:23,color:colors.navy},muted:{fontSize:14,lineHeight:20,color:colors.muted}
}));
