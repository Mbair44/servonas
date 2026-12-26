export const androidBookingChannelId = "servonas-bookings-v1";

export function androidBookingChannel(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const {type, notificationKind} = data as {type?: unknown; notificationKind?: unknown};
  if (type !== "booking_confirmed" || notificationKind === "booking_payment_received") return undefined;
  return androidBookingChannelId;
}

export function foregroundPushBehavior(platform: string, data: unknown) {
  return {
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: platform === "android" && !!androidBookingChannel(data),
    shouldSetBadge: false,
  };
}
