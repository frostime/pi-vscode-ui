import type { HostToWebviewMessage } from "@frostime/pi-client/shared/bridge/hostToWebview";
import type { WebviewToHostMessage } from "@frostime/pi-client/shared/bridge/webviewToHost";
import type { DesktopSettingsAction, DesktopSettingsTarget, DesktopSettingsView } from "./desktopSettings.js";
import type { GitStatus, GitWorktrees } from "./desktopGitStatus.js";
import type { DesktopUpdateAction, DesktopUpdateView } from "./desktopUpdates.js";

export interface DesktopProject {
  id: string;
  name: string;
  cwd: string;
}

export const DESKTOP_SIDEBAR_WIDTH = { default: 252, min: 180, max: 340 } as const;

export interface DesktopSidebarLayout {
  hidden: boolean;
  width: number;
}

export interface DesktopProjectActivity {
  total: number;
  running: number;
  waitingSessionIds: string[];
}

/** One menu entry, projected from the main-process Project action registry. */
export interface DesktopProjectActionView {
  id: string;
  label: string;
  icon: string;
  /** Missing means Open In. Command actions are shown only in the main-panel Project menu. */
  section?: "actions";
  scope?: "global" | "project";
  projectId?: string;
}

export interface DesktopProjectNavigationView {
  sidebar: DesktopSidebarLayout;
  sessionProjects: Record<string, string>;
  activity: Record<string, DesktopProjectActivity>;
}

export interface DesktopProjectsView {
  projects: DesktopProject[];
  activeProjectId: string | null;
  /** Desktop-only navigation metadata; never copied into the shared Session model. */
  navigation?: DesktopProjectNavigationView;
  /** Actions detected at startup; transient, never persisted with the Project list. */
  actions?: DesktopProjectActionView[];
  /** Transient persistence status, never part of the saved Project data. */
  stateError?: string;
}

export type DesktopDialog =
  | { id: string; kind: "pick"; title: string; placeholder: string; matchOnDescription: boolean; matchOnDetail: boolean; items: Array<{ id: string; label: string; description?: string; detail?: string; alwaysShow?: boolean; separator?: boolean }> }
  | { id: string; kind: "input"; title: string; prompt: string; placeholder: string; value: string; error?: string };

export interface DesktopResumeView {
  id: string;
  phase: "finding" | "choosing" | "opening" | "loading" | "failed";
  visible: boolean;
  project: string;
  projectId?: string;
  cwd: string;
  selection?: "session" | "file" | "confirmation";
  pickerId?: string;
  sessionId?: string;
  sessionTitle?: string;
  error?: string;
}

/** The renderer gets this finite bridge, never raw native commands or Node access. */
export interface DesktopApi {
  postClientMessage(message: WebviewToHostMessage): void;
  onClientMessage(listener: (message: HostToWebviewMessage) => void): () => void;
  /** Desktop-local presentation failure, outside the shared client protocol. */
  onTransportBlocked(listener: (blocked: boolean) => void): () => void;
  requestProjects(): void;
  addProject(): void;
  removeProject(id: string): void;
  selectProject(id: string): void;
  /** Moves a Project to `index`, counted after removing it from its current position. */
  moveProject(id: string, index: number): void;
  /** Runs one action from the projected menu; the root directory never comes from the renderer. */
  projectAction(id: string, action: string): void;
  projectGitWorktrees(projectId: string): Promise<GitWorktrees>;
  projectGitStatus(worktreeId: string): Promise<GitStatus>;
  /** Creates a regular or temporary Session directly in the named Project. */
  createProjectSession(id: string, ephemeral?: boolean): void;
  /** Starts the Resume picker scoped to the named Project without switching Projects on cancel. */
  resumeProjectSession(id: string): void;
  setSidebar(layout: DesktopSidebarLayout): void;
  onProjects(listener: (view: DesktopProjectsView) => void): () => void;
  onDialog(listener: (request: DesktopDialog | null) => void): () => void;
  respondDialog(id: string, value: string | null): void;
  onResume(listener: (view: DesktopResumeView | null) => void): () => void;
  requestResume(): void;
  showResume(id: string): void;
  dismissResume(id: string): void;
  settings(action: DesktopSettingsAction): Promise<DesktopSettingsView>;
  onSettings(listener: (view: DesktopSettingsView) => void): () => void;
  onOpenSettings(listener: (target: DesktopSettingsTarget) => void): () => void;
  /** Finite update actions only; packages, sources and installer options stay in the host. */
  updates(action: DesktopUpdateAction): Promise<DesktopUpdateView>;
  onUpdates(listener: (view: DesktopUpdateView) => void): () => void;
}

declare global {
  interface Window { frostpiDesktop: DesktopApi }
}
