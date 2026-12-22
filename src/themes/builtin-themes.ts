import type { ThemeDefinition, SemanticTokens } from "./theme-types";

/** Create base semantic tokens for a light theme */
function createLightTokens(accent: string, bg: string, surface: string): SemanticTokens {
  return {
    surfaces: {
      background: bg,
      surface,
      surfaceRaised: "#ffffff",
      panel: "#f8f9fa",
      sidebar: "#f1f3f5",
      header: "#ffffff",
      statusBar: accent,
    },
    text: {
      text: "#212529",
      textMuted: "#6c757d",
      textOnAccent: "#ffffff",
    },
    borders: {
      border: "#dee2e6",
      borderStrong: "#adb5bd",
      hover: "#e9ecef",
      selection: `color-mix(in srgb, ${accent} 20%, transparent)`,
      focusRing: accent,
    },
    status: {
      success: "#12b886",
      warning: "#fd7e14",
      danger: "#fa5252",
      info: "#228be6",
    },
    accent: {
      accent,
      accentHover: shadeColor(accent, -15),
    },
  };
}

/** Create base semantic tokens for a dark theme */
function createDarkTokens(accent: string, bg: string, surface: string, panel: string): SemanticTokens {
  return {
    surfaces: {
      background: bg,
      surface,
      surfaceRaised: lightenColor(surface, 5),
      panel,
      sidebar: darkenColor(panel, 5),
      header: bg,
      statusBar: accent,
    },
    text: {
      text: "#f8f9fa",
      textMuted: "#adb5bd",
      textOnAccent: "#000000",
    },
    borders: {
      border: "#343a40",
      borderStrong: "#495057",
      hover: "#212529",
      selection: `color-mix(in srgb, ${accent} 30%, transparent)`,
      focusRing: accent,
    },
    status: {
      success: "#40c057",
      warning: "#fab005",
      danger: "#ff6b6b",
      info: "#339af0",
    },
    accent: {
      accent,
      accentHover: lightenColor(accent, 15),
    },
  };
}

/** Simple color manipulation helpers */
function shadeColor(hex: string, percent: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * (1 + percent / 100)))));
  return rgbToHex(r, g, b);
}

function lightenColor(hex: string, percent: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb.map((c) => Math.max(0, Math.min(255, Math.round(c + (255 - c) * (percent / 100)))));
  return rgbToHex(r, g, b);
}

function darkenColor(hex: string, percent: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * (1 - percent / 100)))));
  return rgbToHex(r, g, b);
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/** ===========================================
 *  LIGHT THEMES
 *  =========================================== */

// Ayu Light
const ayuLightTokens = createLightTokens(
  "#5c6bc0", // accent (indigo)
  "#fafafa", // background
  "#ffffff"
);
ayuLightTokens.surfaces.panel = "#f5f5f5";
ayuLightTokens.surfaces.sidebar = "#eeeeee";
ayuLightTokens.status.success = "#a0d468";
ayuLightTokens.status.warning = "#ffb454";
ayuLightTokens.status.danger = "#e95656";
ayuLightTokens.status.info = "#5c6bc0";

export const ayuLight: ThemeDefinition = {
  id: "light-ayu",
  label: "Ayu Light",
  appearance: "light",
  accentColor: "#5c6bc0",
  tokens: ayuLightTokens,
  primaryColorName: "indigo",
};

// Catppuccin Latte
const latteTokens = createLightTokens(
  "#8839ef", // accent (mauve)
  "#eff1f5", // background
  "#ffffff"
);
latteTokens.surfaces.panel = "#e6e9ef";
latteTokens.surfaces.sidebar = "#dce0e8";
latteTokens.status.success = "#40a02b";
latteTokens.status.warning = "#df8e1d";
latteTokens.status.danger = "#d20f39";
latteTokens.status.info = "#1e66f5";

export const catppuccinLatte: ThemeDefinition = {
  id: "light-catppuccin-latte",
  label: "Catppuccin Latte",
  appearance: "light",
  accentColor: "#8839ef",
  tokens: latteTokens,
  primaryColorName: "violet",
};

// Everforest Light
const everforestLightTokens = createLightTokens(
  "#7fbbb3", // accent (aqua)
  "#fdf6e3", // background (cream)
  "#fdf6e3"
);
everforestLightTokens.surfaces.panel = "#f4ede3";
everforestLightTokens.surfaces.sidebar = "#ede3da";
everforestLightTokens.surfaces.header = "#fdf6e3";
everforestLightTokens.text.text = "#5c6a72";
everforestLightTokens.text.textMuted = "#8899a3";
everforestLightTokens.status.success = "#a7c080";
everforestLightTokens.status.warning = "#e69875";
everforestLightTokens.status.danger = "#e67e80";
everforestLightTokens.status.info = "#7fbbb3";

export const everforestLight: ThemeDefinition = {
  id: "light-everforest",
  label: "Everforest Light",
  appearance: "light",
  accentColor: "#7fbbb3",
  tokens: everforestLightTokens,
  primaryColorName: "teal",
};

// Flexoki Light
const flexokiLightTokens = createLightTokens(
  "#1756a0", // accent (blue)
  "#fffcf0", // background (paper)
  "#fffcf0"
);
flexokiLightTokens.surfaces.panel = "#f2eade";
flexokiLightTokens.surfaces.sidebar = "#e6ddd2";
flexokiLightTokens.surfaces.header = "#fffcf0";
flexokiLightTokens.text.text = "#1c1b1a";
flexokiLightTokens.text.textMuted = "#726d65";
flexokiLightTokens.status.success = "#66800b";
flexokiLightTokens.status.warning = "#a02f08";
flexokiLightTokens.status.danger = "#b72d1e";
flexokiLightTokens.status.info = "#1756a0";

export const flexokiLight: ThemeDefinition = {
  id: "light-flexoki",
  label: "Flexoki Light",
  appearance: "light",
  accentColor: "#1756a0",
  tokens: flexokiLightTokens,
  primaryColorName: "blue",
};

// GitHub Light
const githubLightTokens = createLightTokens(
  "#0969da", // accent (blue)
  "#ffffff", // background
  "#ffffff"
);
githubLightTokens.surfaces.panel = "#f6f8fa";
githubLightTokens.surfaces.sidebar = "#f6f8fa";
githubLightTokens.status.success = "#1a7f37";
githubLightTokens.status.warning = "#9a6700";
githubLightTokens.status.danger = "#cf222e";
githubLightTokens.status.info = "#0969da";

export const githubLight: ThemeDefinition = {
  id: "light-github",
  label: "GitHub Light",
  appearance: "light",
  accentColor: "#0969da",
  tokens: githubLightTokens,
  primaryColorName: "blue",
};

// Gruvbox Light
const gruvboxLightTokens = createLightTokens(
  "#076678", // accent (aqua)
  "#fbf1c7", // background
  "#fbf1c7"
);
gruvboxLightTokens.surfaces.panel = "#f2e5bc";
gruvboxLightTokens.surfaces.sidebar = "#ebdbb2";
gruvboxLightTokens.text.text = "#3c3836";
gruvboxLightTokens.text.textMuted = "#7c6f64";
gruvboxLightTokens.status.success = "#427b58";
gruvboxLightTokens.status.warning = "#b57614";
gruvboxLightTokens.status.danger = "#9d0006";
gruvboxLightTokens.status.info = "#076678";

export const gruvboxLight: ThemeDefinition = {
  id: "light-gruvbox",
  label: "Gruvbox Light",
  appearance: "light",
  accentColor: "#076678",
  tokens: gruvboxLightTokens,
  primaryColorName: "cyan",
};

// Legacy Light Blue (renamed from light-blue)
const legacyLightBlueTokens = createLightTokens(
  "#339af0", // accent (blue)
  "#ffffff", // background
  "#ffffff"
);
legacyLightBlueTokens.surfaces.panel = "#f8f9fa";
legacyLightBlueTokens.surfaces.sidebar = "#f1f3f5";
legacyLightBlueTokens.status.success = "#2b8a3e";
legacyLightBlueTokens.status.warning = "#e67700";
legacyLightBlueTokens.status.danger = "#c92a2a";
legacyLightBlueTokens.status.info = "#1971c2";

export const legacyLightBlue: ThemeDefinition = {
  id: "light-blue",
  label: "Light Blue (Default)",
  appearance: "light",
  accentColor: "#339af0",
  tokens: legacyLightBlueTokens,
  primaryColorName: "blue",
};

// Legacy Light Gray (renamed from light-gray)
const legacyLightGrayTokens = createLightTokens(
  "#495057", // accent (gray)
  "#ffffff", // background
  "#ffffff"
);
legacyLightGrayTokens.surfaces.panel = "#f8f9fa";
legacyLightGrayTokens.surfaces.sidebar = "#f1f3f5";
legacyLightGrayTokens.status.success = "#2b8a3e";
legacyLightGrayTokens.status.warning = "#e67700";
legacyLightGrayTokens.status.danger = "#c92a2a";
legacyLightGrayTokens.status.info = "#1971c2";

export const legacyLightGray: ThemeDefinition = {
  id: "light-gray",
  label: "Light Gray (Minimal)",
  appearance: "light",
  accentColor: "#495057",
  tokens: legacyLightGrayTokens,
  primaryColorName: "gray",
};

// Legacy Light Teal (renamed from light-teal)
const legacyLightTealTokens = createLightTokens(
  "#12b886", // accent (teal)
  "#e6fcf5", // background
  "#e6fcf5"
);
legacyLightTealTokens.surfaces.panel = "#c3fae8";
legacyLightTealTokens.surfaces.sidebar = "#96f2d7";
legacyLightTealTokens.status.success = "#0ca678";
legacyLightTealTokens.status.warning = "#e67700";
legacyLightTealTokens.status.danger = "#c92a2a";
legacyLightTealTokens.status.info = "#109868";

export const legacyLightTeal: ThemeDefinition = {
  id: "light-teal",
  label: "Light Teal (Nature)",
  appearance: "light",
  accentColor: "#12b886",
  tokens: legacyLightTealTokens,
  primaryColorName: "teal",
};

/** ===========================================
 *  DARK THEMES
 *  =========================================== */

// Aura (dark)
const auraTokens = createDarkTokens(
  "#a371f7", // accent (purple)
  "#181818", // background
  "#1f1f1f", // surface
  "#242424"  // panel
);
auraTokens.surfaces.sidebar = "#1a1a1a";
auraTokens.status.success = "#4ade80";
auraTokens.status.warning = "#fbbf24";
auraTokens.status.danger = "#f87171";
auraTokens.status.info = "#60a5fa";

export const aura: ThemeDefinition = {
  id: "dark-aura",
  label: "Aura",
  appearance: "dark",
  accentColor: "#a371f7",
  tokens: auraTokens,
  primaryColorName: "violet",
};

// Ayu Dark
const ayuDarkTokens = createDarkTokens(
  "#ffb454", // accent (orange)
  "#0f1419", // background
  "#13181d", // surface
  "#181c22"  // panel
);
ayuDarkTokens.surfaces.sidebar = "#0d1116";
ayuDarkTokens.text.text = "#bfbab0";
ayuDarkTokens.text.textMuted = "#5c6773";
ayuDarkTokens.status.success = "#a0d468";
ayuDarkTokens.status.warning = "#ffb454";
ayuDarkTokens.status.danger = "#e95656";
ayuDarkTokens.status.info = "#5c6bc0";

export const ayuDark: ThemeDefinition = {
  id: "dark-ayu",
  label: "Ayu Dark",
  appearance: "dark",
  accentColor: "#ffb454",
  tokens: ayuDarkTokens,
  primaryColorName: "orange",
};

// Carbonfox (Nightfox family)
const carbonfoxTokens = createDarkTokens(
  "#719cd6", // accent (blue)
  "#161616", // background
  "#1e1e1e", // surface
  "#232323"  // panel
);
carbonfoxTokens.surfaces.sidebar = "#1a1a1a";
carbonfoxTokens.text.text = "#d4d4d4";
carbonfoxTokens.text.textMuted = "#7e7e7e";
carbonfoxTokens.status.success = "#a6da95";
carbonfoxTokens.status.warning = "#eed49f";
carbonfoxTokens.status.danger = "#ee99a0";
carbonfoxTokens.status.info = "#719cd6";

export const carbonfox: ThemeDefinition = {
  id: "dark-carbonfox",
  label: "Carbonfox",
  appearance: "dark",
  accentColor: "#719cd6",
  tokens: carbonfoxTokens,
  primaryColorName: "blue",
};

// Catppuccin Mocha
const mochaTokens = createDarkTokens(
  "#cba6f7", // accent (mauve)
  "#1e1e2e", // background
  "#313244", // surface
  "#1e1e2e"  // panel (same as bg)
);
mochaTokens.surfaces.sidebar = "#181825";
mochaTokens.surfaces.panel = "#1e1e2e";
mochaTokens.surfaces.header = "#1e1e2e";
mochaTokens.text.text = "#cdd6f4";
mochaTokens.text.textMuted = "#a6adc8";
mochaTokens.status.success = "#a6e3a1";
mochaTokens.status.warning = "#f9e2af";
mochaTokens.status.danger = "#f38ba8";
mochaTokens.status.info = "#89b4fa";

export const catppuccinMocha: ThemeDefinition = {
  id: "dark-catppuccin-mocha",
  label: "Catppuccin Mocha",
  appearance: "dark",
  accentColor: "#cba6f7",
  tokens: mochaTokens,
  primaryColorName: "violet",
};

// Dracula
const draculaTokens = createDarkTokens(
  "#bd93f9", // accent (purple)
  "#282a36", // background
  "#44475a", // surface
  "#282a36"  // panel
);
draculaTokens.surfaces.sidebar = "#21222c";
draculaTokens.text.text = "#f8f8f2";
draculaTokens.text.textMuted = "#6272a4";
draculaTokens.status.success = "#50fa7b";
draculaTokens.status.warning = "#f1fa8c";
draculaTokens.status.danger = "#ff5555";
draculaTokens.status.info = "#8be9fd";

export const dracula: ThemeDefinition = {
  id: "dark-dracula",
  label: "Dracula",
  appearance: "dark",
  accentColor: "#bd93f9",
  tokens: draculaTokens,
  primaryColorName: "violet",
};

// GitHub Dark
const githubDarkTokens = createDarkTokens(
  "#58a6ff", // accent (blue)
  "#0d1117", // background
  "#161b22", // surface
  "#161b22"  // panel
);
githubDarkTokens.surfaces.sidebar = "#0d1117";
githubDarkTokens.surfaces.header = "#0d1117";
githubDarkTokens.text.text = "#e6edf3";
githubDarkTokens.text.textMuted = "#8b949e";
githubDarkTokens.status.success = "#3fb950";
githubDarkTokens.status.warning = "#d29922";
githubDarkTokens.status.danger = "#f85149";
githubDarkTokens.status.info = "#58a6ff";

export const githubDark: ThemeDefinition = {
  id: "dark-github",
  label: "GitHub Dark",
  appearance: "dark",
  accentColor: "#58a6ff",
  tokens: githubDarkTokens,
  primaryColorName: "blue",
};

// Gruvbox Dark
const gruvboxDarkTokens = createDarkTokens(
  "#8ec07c", // accent (green)
  "#282828", // background
  "#3c3836", // surface
  "#282828"  // panel
);
gruvboxDarkTokens.surfaces.sidebar = "#1d2021";
gruvboxDarkTokens.surfaces.header = "#282828";
gruvboxDarkTokens.text.text = "#ebdbb2";
gruvboxDarkTokens.text.textMuted = "#928374";
gruvboxDarkTokens.status.success = "#b8bb26";
gruvboxDarkTokens.status.warning = "#fabd2f";
gruvboxDarkTokens.status.danger = "#fb4934";
gruvboxDarkTokens.status.info = "#83a598";

export const gruvboxDark: ThemeDefinition = {
  id: "dark-gruvbox",
  label: "Gruvbox Dark",
  appearance: "dark",
  accentColor: "#8ec07c",
  tokens: gruvboxDarkTokens,
  primaryColorName: "green",
};

// Night Owl
const nightOwlTokens = createDarkTokens(
  "#c792ea", // accent (purple)
  "#011627", // background
  "#1d3b53", // surface
  "#011627"  // panel
);
nightOwlTokens.surfaces.sidebar = "#011627";
nightOwlTokens.surfaces.header = "#011627";
nightOwlTokens.text.text = "#d6deeb";
nightOwlTokens.text.textMuted = "#5f7e97";
nightOwlTokens.status.success = "#22da6e";
nightOwlTokens.status.warning = "#ffeb3b";
nightOwlTokens.status.danger = "#ef5350";
nightOwlTokens.status.info = "#82aaff";

export const nightOwl: ThemeDefinition = {
  id: "dark-night-owl",
  label: "Night Owl",
  appearance: "dark",
  accentColor: "#c792ea",
  tokens: nightOwlTokens,
  primaryColorName: "violet",
};

// Legacy Dark Blue (renamed from dark-blue)
const legacyDarkBlueTokens = createDarkTokens(
  "#339af0", // accent (blue)
  "#1a1b1e", // background
  "#25262b", // surface
  "#25262b"  // panel
);
legacyDarkBlueTokens.surfaces.sidebar = "#141517";
legacyDarkBlueTokens.surfaces.header = "#1a1b1e";
legacyDarkBlueTokens.surfaces.statusBar = "#25262b";
legacyDarkBlueTokens.text.text = "#c1c2c5";
legacyDarkBlueTokens.text.textMuted = "#909296";
legacyDarkBlueTokens.status.success = "#40c057";
legacyDarkBlueTokens.status.warning = "#fab005";
legacyDarkBlueTokens.status.danger = "#fa5252";
legacyDarkBlueTokens.status.info = "#339af0";

export const legacyDarkBlue: ThemeDefinition = {
  id: "dark-blue",
  label: "Dark Blue (Default)",
  appearance: "dark",
  accentColor: "#339af0",
  tokens: legacyDarkBlueTokens,
  primaryColorName: "blue",
};

// Legacy Deep Black / OLED (renamed from dark-deep)
const legacyDarkDeepTokens = createDarkTokens(
  "#be4bdb", // accent (violet)
  "#000000", // background (pure black)
  "#0c0d21", // surface
  "#1c1d20"  // panel
);
legacyDarkDeepTokens.surfaces.sidebar = "#000000";
legacyDarkDeepTokens.surfaces.header = "#000000";
legacyDarkDeepTokens.surfaces.statusBar = "#0c0d21";
legacyDarkDeepTokens.text.text = "#d5d7e0";
legacyDarkDeepTokens.text.textMuted = "#8c8fa3";
legacyDarkDeepTokens.status.success = "#40c057";
legacyDarkDeepTokens.status.warning = "#fab005";
legacyDarkDeepTokens.status.danger = "#fa5252";
legacyDarkDeepTokens.status.info = "#be4bdb";

export const legacyDarkDeep: ThemeDefinition = {
  id: "dark-deep",
  label: "Deep Black (OLED)",
  appearance: "dark",
  accentColor: "#be4bdb",
  tokens: legacyDarkDeepTokens,
  primaryColorName: "violet",
};

// Legacy Monokai Vivid (renamed from dark-monokai)
const legacyMonokaiTokens = createDarkTokens(
  "#f92672", // accent (pink/red)
  "#272822", // background
  "#272822", // surface
  "#272822"  // panel
);
legacyMonokaiTokens.surfaces.sidebar = "#1e1f1c";
legacyMonokaiTokens.surfaces.header = "#272822";
legacyMonokaiTokens.surfaces.statusBar = "#ae81ff";
legacyMonokaiTokens.text.text = "#f8f8f2";
legacyMonokaiTokens.text.textMuted = "#75715e";
legacyMonokaiTokens.status.success = "#a6e22e";
legacyMonokaiTokens.status.warning = "#e6db74";
legacyMonokaiTokens.status.danger = "#f92672";
legacyMonokaiTokens.status.info = "#66d9ef";

export const legacyMonokai: ThemeDefinition = {
  id: "dark-monokai",
  label: "Monokai Vivid",
  appearance: "dark",
  accentColor: "#f92672",
  tokens: legacyMonokaiTokens,
  primaryColorName: "red",
};

// Legacy Nordic Cool (renamed from dark-nord)
const legacyNordTokens = createDarkTokens(
  "#88c0d0", // accent (cyan)
  "#2e3440", // background
  "#3b4252", // surface
  "#3b4252"  // panel
);
legacyNordTokens.surfaces.sidebar = "#3b4252";
legacyNordTokens.surfaces.header = "#2e3440";
legacyNordTokens.surfaces.statusBar = "#5e81ac";
legacyNordTokens.text.text = "#d8dee9";
legacyNordTokens.text.textMuted = "#8fbcbb";
legacyNordTokens.status.success = "#a3be8c";
legacyNordTokens.status.warning = "#ebcb8b";
legacyNordTokens.status.danger = "#bf616a";
legacyNordTokens.status.info = "#88c0d0";

export const legacyNord: ThemeDefinition = {
  id: "dark-nord",
  label: "Nordic Cool",
  appearance: "dark",
  accentColor: "#88c0d0",
  tokens: legacyNordTokens,
  primaryColorName: "cyan",
};

/** ===========================================
 *  EXPORT ALL THEMES
 *  =========================================== */

// Muted text is checked against every application chrome surface, not the status bar.
const readableMuted: Record<string, string> = {
  "light-ayu": "#646d74",
  "light-catppuccin-latte": "#5c636a",
  "light-everforest": "#5c686f",
  "light-flexoki": "#67625b",
  "light-github": "#6a737b",
  "light-gruvbox": "#6b5f56",
  "light-blue": "#687078",
  "light-gray": "#687078",
  "light-teal": "#5d656c",
  "dark-ayu": "#838b95",
  "dark-carbonfox": "#909090",
  "dark-dracula": "#bdc4d9",
  "dark-gruvbox": "#b7ada3",
  "dark-night-owl": "#9fb2c1",
  "dark-blue": "#97999c",
  "dark-monokai": "#9d9a8d",
  "dark-nord": "#9ac3c2",
};

export const BUILTIN_THEMES: ThemeDefinition[] = [
  // Light (10)
  ayuLight,
  catppuccinLatte,
  everforestLight,
  flexokiLight,
  githubLight,
  gruvboxLight,
  legacyLightBlue,
  legacyLightGray,
  legacyLightTeal,
  // Dark (11)
  aura,
  ayuDark,
  carbonfox,
  catppuccinMocha,
  dracula,
  githubDark,
  gruvboxDark,
  nightOwl,
  legacyDarkBlue,
  legacyDarkDeep,
  legacyMonokai,
  legacyNord,
].map((theme) => ({
  ...theme,
  tokens: {
    ...theme.tokens,
    text: { ...theme.tokens.text, textMuted: readableMuted[theme.id] ?? theme.tokens.text.textMuted },
    borders: { ...theme.tokens.borders, focusRing: theme.appearance === "light" ? "#000000" : "#ffffff" },
  },
}));

export const BUILTIN_THEMES_BY_ID: Record<string, ThemeDefinition> = Object.fromEntries(
  BUILTIN_THEMES.map((t) => [t.id, t])
);

export const LIGHT_THEMES = BUILTIN_THEMES.filter((t) => t.appearance === "light");
export const DARK_THEMES = BUILTIN_THEMES.filter((t) => t.appearance === "dark");

export const DEFAULT_LIGHT_THEME_ID = "light-blue";
export const DEFAULT_DARK_THEME_ID = "dark-blue";
