import {createContext, useCallback, useContext, useEffect, useMemo, useState} from "react";
import {useColorScheme} from "react-native";
import * as SecureStore from "expo-secure-store";
import {palettes, resolveAppearance, type AppearancePreference, type MobileColors} from "../lib/theme";

import {createAppearanceStore} from "../lib/appearanceStore";
const store=createAppearanceStore(SecureStore);
type ThemeContextValue = {
  colors: MobileColors;
  preference: AppearancePreference;
  setPreference: (value: AppearancePreference) => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);
export function ThemeProvider({children}: {children: React.ReactNode}) {
  const system = useColorScheme();
  const [preference, setValue] = useState<AppearancePreference>("system");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void store.read().then(value => {
      if (active) setValue(value);
    }).catch(() => undefined).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  const setPreference = useCallback((value: AppearancePreference) => {
    setValue(value);
    void store.write(value).catch(() => undefined);
  }, []);
  const colors = palettes[resolveAppearance(preference, system)];
  const value = useMemo(() => ({colors, preference, setPreference}), [colors, preference, setPreference]);
  if (!ready) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("Mobile theme provider is required");
  return value;
}

/** Resolve each shared stylesheet once per palette. */
export function createThemedStyles<T extends Record<string, object>>(create: (colors: MobileColors) => T) {
  const cache = new Map<MobileColors, T>();
  return function useThemedStyles() {
    const {colors} = useAppTheme();
    let styles = cache.get(colors);
    if (!styles) {
      styles = create(colors);
      cache.set(colors, styles);
    }
    return styles;
  };
}
