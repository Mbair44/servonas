import * as Location from "expo-location";
import {Alert, Linking} from "react-native";

export type PunchLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string;
};

export async function capturePunchLocation(): Promise<PunchLocation> {
  if (!await Location.hasServicesEnabledAsync()) {
    throw new Error("Location services are off. Turn them on and try again.");
  }
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== "granted") {
    if (!permission.canAskAgain) {
      Alert.alert("Location permission required", "Allow location while using Servonas in your phone settings to record this punch.", [
        {text: "Cancel", style: "cancel"},
        {text: "Open Settings", onPress: () => {void Linking.openSettings();}},
      ]);
    }
    throw new Error("Location permission is required to record this punch. Check your permissions and try again.");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({accuracy: Location.Accuracy.High}),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("GPS timed out. Move to an area with a clearer signal and try again.")), 20000);
      }),
    ]);
    const {latitude, longitude, accuracy} = position.coords;
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
        accuracy === null || !Number.isFinite(accuracy) || accuracy < 0 ||
        !Number.isFinite(position.timestamp) || Math.abs(Date.now() - position.timestamp) > 300000) {
      throw new Error("A current GPS fix is unavailable. Try again.");
    }
    return {latitude, longitude, accuracy, timestamp: new Date(position.timestamp).toISOString()};
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("GPS timed out") || error.message.startsWith("A current GPS"))) throw error;
    throw new Error("GPS is unavailable. Check location services and try again.");
  } finally {
    if (timer) clearTimeout(timer);
  }
}
