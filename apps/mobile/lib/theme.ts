export type AppearancePreference = "system" | "light" | "dark";
export type Appearance = Exclude<AppearancePreference, "system">;

const light = {
  background: "#F4F6F9", card: "#FFFFFF", navy: "#172337", muted: "#53647A",
  blue: "#205BC4", border: "#DCE3ED", softBlue: "#E8F0FF", danger: "#A72D36",
  success: "#176346", successSurface: "#E1F4EA", warning: "#854B0B",
  warningSurface: "#FFF0D7", dangerSurface: "#FCE8E9", onPrimary: "#FFFFFF",
  primarySurface: "#174894", onPrimarySurface: "#FFFFFF",
  purple: "#6637A5", purpleSurface: "#F1EAFE", tabInactive: "#40536D",
};
const dark: typeof light = {
  background: "#101722", card: "#192332", navy: "#F1F5FC", muted: "#A8B8CE",
  blue: "#8AB5FF", border: "#303E52", softBlue: "#233B60", danger: "#FFABB0",
  success: "#86E0B4", successSurface: "#173D32", warning: "#FFD18A",
  warningSurface: "#42321C", dangerSurface: "#49282E", onPrimary: "#10213C",
  primarySurface: "#203E6A", onPrimarySurface: "#FFFFFF",
  purple: "#C9ACFF", purpleSurface: "#34264D", tabInactive: "#C4D1E4",
};
export const palettes = { light, dark };
export type MobileColors = typeof light;
export const tokens = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, screen: 20, xl: 24, xxl: 32 },
  radius: { field: 13, card: 20, sheet: 24, pill: 30 },
  target: { min: 48 },
  type: { title: 32, section: 21, card: 16, body: 15, caption: 12 },
  elevation: { card: 1, sheet: 8 },
} as const;

export function parseAppearance(value: unknown): AppearancePreference {
  return value === "light" || value === "dark" ? value : "system";
}
export function resolveAppearance(preference: AppearancePreference, system: string | null | undefined): Appearance {
  return preference === "system" ? (system === "dark" ? "dark" : "light") : preference;
}
