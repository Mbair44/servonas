export type UpgradeCapability = "sms_messaging"|"voice_calling"|"smart_upsells"|"fleet_route_management"|"multi_location"|"advanced_reporting"|"advanced_team_permissions";
const names:Record<UpgradeCapability,string>={
 sms_messaging:"SMS and MMS",voice_calling:"Voice calling",smart_upsells:"Smart Upsells",
 fleet_route_management:"Fleet routing",multi_location:"Multiple locations",
 advanced_reporting:"Advanced reporting",advanced_team_permissions:"Advanced team permissions",
};
export function capabilityUpgrade(capability:string){
 if(!(capability in names))return null;
 const key=capability as UpgradeCapability;
 const scale=["multi_location","advanced_reporting","advanced_team_permissions"].includes(key);
 const tier=scale?"Scale":"Growth",price=scale?"$150":"$50";
 return {feature:names[key],tier,price,message:`${names[key]} requires ${tier} (${price}/month).`};
}

import {z} from "zod";
export const mobileMessagingAccessResponseSchema=z.object({
 data:z.object({smsAllowed:z.boolean(),upgradeMessage:z.string().nullable()}),
});
