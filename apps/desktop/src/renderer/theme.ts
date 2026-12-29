import { desktopThemes, type DesktopTheme } from "../shared/desktopSettings.js";

export function applyDesktopTheme(theme: DesktopTheme): void {
  const kind = desktopThemes[theme].kind;
  document.documentElement.dataset.desktopTheme = theme;
  document.documentElement.dataset.desktopThemeKind = kind;
  // Shared diagrams use the same theme-kind signal as VS Code Webviews.
  document.body.dataset.vscodeThemeKind = `vscode-${kind}`;
  document.body.classList.toggle("vscode-dark", kind === "dark");
  document.body.classList.toggle("vscode-light", kind === "light");
}
