import type { DesignTokens, StyleVariant } from "./types";

export interface LuxuryThemePreset {
  id: string;
  name: string;
  tokens: Pick<
    DesignTokens,
    "bgStart" | "bgEnd" | "surface" | "accent" | "secondary" | "text" | "muted" | "badgeBg" | "badgeText" | "dark"
  >;
}

export const LUXURY_THEME_PRESETS: LuxuryThemePreset[] = [
  {
    id: "royal-crimson-gold",
    name: "Royal Crimson Gold",
    tokens: {
      bgStart: "#450614",
      bgEnd: "#160208",
      surface: "#5a0e20",
      accent: "#f6c453",
      secondary: "#fb7185",
      text: "#fff8eb",
      muted: "#f7d9b4",
      badgeBg: "#f6c453",
      badgeText: "#2b050f",
      dark: true,
    },
  },
  {
    id: "obsidian-champagne",
    name: "Obsidian Champagne",
    tokens: {
      bgStart: "#090d1a",
      bgEnd: "#1b1438",
      surface: "#151c36",
      accent: "#fcd34d",
      secondary: "#f97316",
      text: "#f8fafc",
      muted: "#cbd5e1",
      badgeBg: "#fcd34d",
      badgeText: "#090d1a",
      dark: true,
    },
  },
  {
    id: "emerald-palace",
    name: "Emerald Palace",
    tokens: {
      bgStart: "#022c22",
      bgEnd: "#011611",
      surface: "#064e3b",
      accent: "#fbbf24",
      secondary: "#34d399",
      text: "#ecfdf5",
      muted: "#a7f3d0",
      badgeBg: "#fbbf24",
      badgeText: "#022c22",
      dark: true,
    },
  },
  {
    id: "alabaster-editorial",
    name: "Alabaster Editorial",
    tokens: {
      bgStart: "#fbf7ef",
      bgEnd: "#f1e6d2",
      surface: "#ffffff",
      accent: "#b0161d",
      secondary: "#d97706",
      text: "#181411",
      muted: "#5e5045",
      badgeBg: "#b0161d",
      badgeText: "#ffffff",
      dark: false,
    },
  },
  {
    id: "midnight-sapphire",
    name: "Midnight Sapphire",
    tokens: {
      bgStart: "#0f172a",
      bgEnd: "#1e1b4b",
      surface: "#172554",
      accent: "#38bdf8",
      secondary: "#facc15",
      text: "#f8fafc",
      muted: "#bae6fd",
      badgeBg: "#facc15",
      badgeText: "#0f172a",
      dark: true,
    },
  },
  {
    id: "marigold-courtyard",
    name: "Marigold Courtyard",
    tokens: {
      bgStart: "#fff7ed",
      bgEnd: "#ffedd5",
      surface: "#ffffff",
      accent: "#c2410c",
      secondary: "#15803d",
      text: "#24130a",
      muted: "#6e5240",
      badgeBg: "#c2410c",
      badgeText: "#ffffff",
      dark: false,
    },
  },
  {
    id: "rose-quartz-silk",
    name: "Rose Quartz Silk",
    tokens: {
      bgStart: "#4c0519",
      bgEnd: "#24030d",
      surface: "#6b0827",
      accent: "#f9a8d4",
      secondary: "#fbbf24",
      text: "#fff1f2",
      muted: "#fecdd3",
      badgeBg: "#fbbf24",
      badgeText: "#4c0519",
      dark: true,
    },
  },
  {
    id: "christmas-pine-gold",
    name: "Christmas Pine & Gold",
    tokens: {
      bgStart: "#052e16",
      bgEnd: "#02180b",
      surface: "#064e3b",
      accent: "#fde047",
      secondary: "#ef4444",
      text: "#f0fdf4",
      muted: "#bbf7d0",
      badgeBg: "#ef4444",
      badgeText: "#ffffff",
      dark: true,
    },
  },
  {
    id: "saffron-heritage",
    name: "Saffron Heritage",
    tokens: {
      bgStart: "#7c2d12",
      bgEnd: "#431407",
      surface: "#9a3412",
      accent: "#fde047",
      secondary: "#fb923c",
      text: "#fffbeb",
      muted: "#fed7aa",
      badgeBg: "#fde047",
      badgeText: "#431407",
      dark: true,
    },
  },
  {
    id: "architectural-stone",
    name: "Architectural Stone",
    tokens: {
      bgStart: "#f5f0e8",
      bgEnd: "#ebe3d5",
      surface: "#ffffff",
      accent: "#b91c1c",
      secondary: "#15803d",
      text: "#18181b",
      muted: "#52525b",
      badgeBg: "#18181b",
      badgeText: "#ffffff",
      dark: false,
    },
  },
];

export const STYLE_ARCHITECTURE_OPTIONS: { variant: StyleVariant; label: string }[] = [
  { variant: "minimal_ivory", label: "Ivory Editorial" },
  { variant: "minimal_noir", label: "Noir Gold" },
  { variant: "minimal_arch", label: "Gallery Arch" },
  { variant: "minimal_colorfield", label: "Colour Field" },
];

