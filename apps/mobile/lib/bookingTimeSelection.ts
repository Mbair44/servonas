export type BookingTimeSelection = {
  hour: string;
  minute: string;
  period: "AM" | "PM";
};

export function parseBookingTime(value: string): BookingTimeSelection {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return { hour: "9", minute: "00", period: "AM" };
  const hour = Number(match[1]);
  return {
    hour: String(hour % 12 || 12),
    minute: match[2],
    period: hour < 12 ? "AM" : "PM",
  };
}

export function serializeBookingTime(selection: BookingTimeSelection): string | null {
  if (!/^\d{1,2}$/.test(selection.hour) || !/^\d{1,2}$/.test(selection.minute)) return null;
  const hour = Number(selection.hour), minute = Number(selection.minute);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  return `${String(hour % 12 + (selection.period === "PM" ? 12 : 0)).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
