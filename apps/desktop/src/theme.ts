export const C = {
  canvas: "#141414",
  sidebar: "#121212",
  raised: "#1E1E1E",
  overlay: "#E8E4DC12",
  overlayStrong: "#E8E4DC22",
  border: "#E8E4DC18",
  sidebarBorder: "#2A2A2A",
  text: "#EDE8E0",
  secondary: "#A8A29A",
  tertiary: "#7A746C",
  ghost: "#57524C",
  accent: "#D4784A",
  accentDim: "#D4784A33",
  onAccent: "#171411",
  danger: "#E06A5C",
  ok: "#7DAB7F",
}

export const FONT = typeof process === "undefined" ? "IBM Plex Sans" : "Helvetica"

export const TITLEBAR_CLEARANCE =
  typeof process !== "undefined" && process.platform === "darwin" ? 86 : 20

export const SIDEBAR_WIDTH = 232
