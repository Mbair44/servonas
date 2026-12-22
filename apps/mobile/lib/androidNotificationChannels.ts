import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { androidBookingChannelId } from "@servonas/shared";

export async function ensureAndroidBookingChannel() {
  if (Platform.OS !== "android") return;
  // Existing channels retain the user's Android settings.
  if (await Notifications.getNotificationChannelAsync(androidBookingChannelId)) return;

  const legacy = await Notifications.getNotificationChannelAsync("default");
  // Carry forward a muted or silenced legacy channel when first creating this one.
  const muted = legacy != null && legacy.importance <= Notifications.AndroidImportance.LOW;
  const silent = legacy != null && legacy.sound === null;
  const importance = muted
    ? legacy.importance
    : silent ? Notifications.AndroidImportance.DEFAULT : Notifications.AndroidImportance.HIGH;
  await Notifications.setNotificationChannelAsync(androidBookingChannelId, {
    name: "New bookings",
    importance,
    sound: muted || silent ? null : "default",
    bypassDnd: false,
  });
}
