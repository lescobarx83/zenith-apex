import { useEffect, useState } from "react";
import type {
  AccentColor,
  FontFamily,
  FontSize,
  ThemeMode,
} from "../types/ipc";

export interface AppearanceSyncOptions {
  themeMode: ThemeMode;
  accentColor?: AccentColor;
  fontFamily?: FontFamily;
  fontSize?: FontSize;
  glassOpacity?: number;
  showAura?: boolean;
}

export function useThemeSync({
  themeMode,
  accentColor = "violet",
  fontFamily = "sans",
  fontSize = "md",
  glassOpacity = 90,
  showAura = true,
}: AppearanceSyncOptions): "light" | "dark" {
  const [systemPrefersLight, setSystemPrefersLight] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-color-scheme: light)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }

    const mediaQuery = window.matchMedia("(prefers-color-scheme: light)");
    setSystemPrefersLight(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersLight(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  const resolvedTheme: "light" | "dark" =
    themeMode === "system"
      ? systemPrefersLight
        ? "light"
        : "dark"
      : themeMode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.accent = accentColor;
    root.dataset.font = fontFamily;
    root.dataset.fontSize = fontSize;
    root.dataset.aura = showAura ? "on" : "off";

    const clampedAlpha = Math.min(100, Math.max(70, glassOpacity)) / 100;
    root.style.setProperty("--zenith-glass-alpha", String(clampedAlpha));
  }, [resolvedTheme, accentColor, fontFamily, fontSize, glassOpacity, showAura]);

  return resolvedTheme;
}
