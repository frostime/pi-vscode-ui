<script lang="ts">
  import type { SessionViewModel } from "$shared/model/sessionViewModel";
  import { postToHost } from "../../bridge/hostBridge";

  let { session = null, noWorkspace = false }: { session?: SessionViewModel | null; noWorkspace?: boolean } = $props();
  const temporarySessionTipId = $props.id();
</script>

<div class="onboarding-view">
  <div class="onboarding-logo"><span>π</span></div>
  {#if noWorkspace}
    <h1>Open a workspace</h1>
    <p>FrostPi runs Pi in the selected workspace so its files, tools, and shell environment match the project you are editing.</p>
    <button class="primary" type="button" onclick={() => postToHost({ type: "openFolder" })}>
      <span class="codicon codicon-folder-opened"></span> Open folder
    </button>
  {:else if session?.status === "failed"}
    <h1>Pi could not start</h1>
    <p class="onboarding-error">{session.error ?? "Unknown startup error"}</p>
    <div class="onboarding-actions">
      {#if !session.isEphemeral}
        <button class="primary" type="button" onclick={() => postToHost({ type: "retryStart", sessionId: session.id })}>
          <span class="codicon codicon-refresh"></span> Retry
        </button>
      {/if}
      <button type="button" onclick={() => postToHost({ type: "configureExecutable" })}>
        <span class="codicon codicon-terminal"></span> Configure Pi
      </button>
      <button type="button" onclick={() => postToHost({ type: "openSettings" })}>
        <span class="codicon codicon-settings-gear"></span> Settings
      </button>
    </div>
    <p class="onboarding-note">If Pi is not installed, install it first. If it is already installed, choose Configure Pi to set its executable path, or check that FrostPi can find Pi and Node.js on PATH. Then retry. FrostPi uses your existing Pi providers, extensions, skills, prompts, and session storage.</p>
  {:else}
    <h1>Start or resume a Pi session</h1>
    <p>Create a session to begin working with Pi in this workspace. A temporary session is never saved.</p>
    <div class="session-launcher">
      <div class="new-session-group" role="group" aria-label="New session options">
        <button class="new-session" type="button" aria-label="New session" onclick={() => postToHost({ type: "createSession" })}>
          <span class="codicon codicon-add" aria-hidden="true"></span>
          <span>New<span class="session-label-suffix">&nbsp;session</span></span>
        </button>
        <button class="temporary-session" type="button" aria-label="Temporary session" aria-describedby={temporarySessionTipId} onclick={() => postToHost({ type: "createSession", ephemeral: true })}>
          <span class="codicon codicon-eye-closed" aria-hidden="true"></span>
          <span class="temporary-session-tip" role="tooltip" id={temporarySessionTipId}>
            <strong>Temporary session</strong>
            <span>Never saved to session history.</span>
          </span>
        </button>
      </div>
      <button class="resume-session" type="button" aria-label="Resume session" onclick={() => postToHost({ type: "resumeSession" })}>
        <span class="codicon codicon-history" aria-hidden="true"></span>
        <span>Resume<span class="session-label-suffix">&nbsp;session</span></span>
      </button>
    </div>
  {/if}
</div>

<style>
.onboarding-logo {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border: 1px solid var(--frost-border);
  border-radius: 16px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--frost-surface) 80%, transparent), color-mix(in srgb, var(--frost-bg-alt) 90%, transparent));
  box-shadow: inset 0 1px rgba(255,255,255,.05), 0 10px 25px rgba(0,0,0,.12);
}
.onboarding-logo :global(span) {
  font-family: Georgia, serif;
  font-size: 24px;
  color: color-mix(in srgb, var(--frost-text) 88%, var(--frost-link));
}
.onboarding-actions :global(button) {
  padding: 5px 10px;
  border-radius: 5px;
  background: var(--frost-secondary-bg);
  cursor: pointer;
  font-size: var(--font-size-detail);
}
.onboarding-view > :global(button) {
  padding: 5px 10px;
  border-radius: 5px;
  background: var(--frost-secondary-bg);
  cursor: pointer;
  font-size: var(--font-size-detail);
}
.onboarding-actions :global(button:hover) { background: var(--frost-secondary-hover); }
.onboarding-view > :global(button:hover) { background: var(--frost-secondary-hover); }
.onboarding-actions :global(.primary) { background: var(--frost-accent); color: var(--frost-accent-text); }
.onboarding-view > :global(.primary) { background: var(--frost-accent); color: var(--frost-accent-text); }
.onboarding-actions :global(.primary:hover) { background: var(--frost-accent-hover); }
.onboarding-view > :global(.primary:hover) { background: var(--frost-accent-hover); }
.onboarding-view {
  container-type: inline-size;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
}
.onboarding-view :global(h1) { margin: 16px 0 5px; font-size: calc(var(--font-size-ui) + 4px); font-weight: 600; }
.onboarding-view :global(p) { max-width: 450px; margin: 0 0 14px; color: var(--frost-muted); font-size: var(--font-size-detail); }
.onboarding-error {
  max-height: 160px;
  overflow: auto;
  padding: 9px 10px;
  background: color-mix(in srgb, var(--frost-error) 8%, var(--frost-surface));
  border: 1px solid color-mix(in srgb, var(--frost-error) 35%, var(--frost-border));
  border-radius: 6px;
  color: var(--frost-error) !important;
  text-align: left;
  white-space: pre-wrap;
  font-family: var(--font-mono);
}
.onboarding-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin-bottom: 14px; }
.onboarding-actions :global(button) { display: inline-flex; align-items: center; gap: 6px; }
.onboarding-note { opacity: .8; }

.session-launcher {
  display: inline-flex;
  align-items: stretch;
  gap: 4px;
  max-width: 100%;
  margin-bottom: 14px;
  padding: 4px;
  border: 1px solid var(--vscode-contrastBorder, var(--frost-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--frost-bg-alt) 55%, var(--frost-surface));
}
.session-launcher button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 10px;
  background: transparent;
  color: var(--frost-text);
  font-size: var(--font-size-compact);
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
}
.session-launcher button:focus-visible {
  outline: 2px solid var(--frost-focus);
  outline-offset: -2px;
}
.new-session-group {
  display: flex;
  align-items: stretch;
  min-width: 0;
  min-height: 34px;
  border: 1px solid var(--vscode-contrastBorder, color-mix(in srgb, var(--frost-link) 35%, transparent));
  border-radius: 8px;
  background: color-mix(in srgb, var(--frost-accent) 16%, transparent);
}
.new-session { flex: 1; border-radius: 7px 0 0 7px; }
.new-session .codicon { color: var(--frost-link); }
.session-launcher .temporary-session {
  position: relative;
  flex: none;
  width: 30px;
  padding: 0;
  border-radius: 0 7px 7px 0;
  color: var(--frost-link);
}
.temporary-session::before {
  content: "";
  position: absolute;
  left: 0;
  top: 50%;
  width: 1px;
  height: 14px;
  transform: translateY(-50%);
  background: color-mix(in srgb, var(--frost-link) 28%, transparent);
}
.new-session-group button:hover {
  background: color-mix(in srgb, var(--frost-accent) 14%, transparent);
}
.resume-session { min-height: 34px; border-radius: 8px; }
.resume-session .codicon { color: var(--frost-muted); }
.session-launcher .resume-session:hover { background: var(--frost-hover); }
.temporary-session-tip {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  z-index: 1;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  padding: 7px 9px;
  border: 1px solid var(--vscode-contrastBorder, var(--frost-border));
  border-radius: 7px;
  background: var(--frost-surface-raised);
  color: var(--frost-text);
  font-size: var(--font-size-detail);
  line-height: 1.5;
  text-align: left;
  box-shadow: var(--frost-shadow);
  visibility: hidden;
  pointer-events: none;
}
.temporary-session-tip > span { color: var(--frost-muted); }
.temporary-session:hover .temporary-session-tip,
.temporary-session:focus-visible .temporary-session-tip { visibility: visible; }

/* Query the panel's available space, not the enclosing editor window. */
@container (max-width: 350px) {
  .session-launcher { width: 100%; }
  .new-session-group { flex: 1.12; }
  .resume-session { flex: .88; }
  .session-label-suffix { display: none; }
  .session-launcher .new-session,
  .session-launcher .resume-session { padding-inline: 8px; }
}
</style>
