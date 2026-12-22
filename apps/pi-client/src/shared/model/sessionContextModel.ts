export const MAX_SESSION_CONTEXT_RESULT_BYTES = 2 * 1024 * 1024;

export interface SessionContextToolView {
  name: string;
  active: boolean;
  description: string;
  source: "built-in" | "extension";
  sourcePath?: string;
  parameters?: unknown;
}

export interface SessionContextSkillView {
  name: string;
  description: string;
  scope?: string;
  path?: string;
}

export interface SessionContextSnapshot {
  capturedAt: number;
  systemPrompt: string | null;
  systemPromptAvailable: boolean;
  promptOrigin: "effective" | "base";
  tools: SessionContextToolView[];
  toolsAvailable: boolean;
  skills: SessionContextSkillView[];
  truncated?: boolean;
}

export type SessionContextInspectResult =
  | { ok: true; snapshot: SessionContextSnapshot }
  | { ok: false; error: string };
