<script lang="ts">
  import { onMount } from "svelte";
  import ClientApp from "@frostime/pi-client/ui";
  import { postToHost } from "@frostime/pi-client/ui/bridge/hostBridge";
  import { presentationStore } from "@frostime/pi-client/ui/state/sessionViewStore.svelte";
  import { withFrostPiCommands, type LocalComposerCommands } from "@frostime/pi-client/ui/features/composer/frostPiCommands";
  import type { DesktopDialog, DesktopProjectsView, DesktopResumeView } from "../shared/desktopBridge.js";
  import type { DesktopUpdateAction, DesktopUpdateView } from "../shared/desktopUpdates.js";
  import VscodeLabel from "./VscodeLabel.svelte";
  import { quickPickMatches } from "./quickPick.js";
  import SettingsPanel from "./SettingsPanel.svelte";
  import ResumeOverlay from "./ResumeOverlay.svelte";
  import SessionLauncherOverlay, { type LauncherMode } from "./SessionLauncherOverlay.svelte";
  import DesktopShell from "./DesktopShell.svelte";
  import { desktopSettingDefinitions, desktopThemes, readDesktopTheme, type DesktopSettingsAction, type DesktopSettingsTarget, type DesktopSettingsView } from "../shared/desktopSettings.js";
  import { applyDesktopTheme } from "./theme.js";
  import { applyDesktopUiTypography } from "./uiTypography.js";
  import { DESKTOP_CLIENT_UI_CAPABILITIES } from "../shared/desktopCapabilities.js";

  let { initialSettings }: { initialSettings: DesktopSettingsView | null } = $props();
  let settingsView = $state<DesktopSettingsView | null>(null);
  let settingsOpen = $state(false);
  let settingsTarget = $state<DesktopSettingsTarget>("all");
  let settingsBusy = $state(false);
  let transportBlocked = $state(false);
  let settingsError = $state("");
  let updatesView = $state<DesktopUpdateView | null>(null);
  let updatesError = $state("");
  const theme = $derived(readDesktopTheme(settingsView?.values ?? {}));

  let projects = $state<DesktopProjectsView>({ projects: [], activeProjectId: null });
  const projectSessions = $derived($presentationStore.sessions.filter((session) =>
    projects.navigation?.sessionProjects[session.id] === projects.activeProjectId));
  let request = $state<DesktopDialog | null>(null);
  let resume = $state<DesktopResumeView | null>(null);
  let launcherMode = $state<LauncherMode | null>(null);
  const resumePicker = $derived(request?.kind === "pick" && request.id === resume?.pickerId ? request : null);
  let input = $state("");
  const visibleItems = $derived.by(() => {
    const pick = request;
    return pick?.kind === "pick" ? pick.items.filter((item) => quickPickMatches(item, input, pick)) : [];
  });

  const commands: LocalComposerCommands = {
    completions: (items) => withFrostPiCommands(items),
    handle: ({ text, hasImages }) => !hasImages && text.trim() === "/resume"
      ? { draft: "clear", execute: () => postToHost({ type: "resumeSession" }) }
      : undefined,
  };

  onMount(() => {
    const unsubscribeTransport = window.frostpiDesktop.onTransportBlocked((value) => transportBlocked = value);
    const unsubscribeProjects = window.frostpiDesktop.onProjects((value) => projects = value);
    const unsubscribeDialog = window.frostpiDesktop.onDialog((value) => {
      const changed = value?.id !== request?.id;
      request = value;
      if (changed) input = value?.kind === "input" ? value.value : "";
    });
    const unsubscribeResume = window.frostpiDesktop.onResume((value) => {
      resume = value;
      if (value?.visible) launcherMode = null;
    });
    const unsubscribeSettings = window.frostpiDesktop.onSettings(applySettings);
    const unsubscribeOpenSettings = window.frostpiDesktop.onOpenSettings(showSettings);
    const unsubscribeUpdates = window.frostpiDesktop.onUpdates((value) => updatesView = value);
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
      if (event.key.toLowerCase() !== "n") return;
      if (settingsOpen || transportBlocked || request !== null || resume?.visible || projects.projects.length === 0) return;
      event.preventDefault();
      openLauncher("new");
    };
    window.addEventListener("keydown", handleShortcut);
    if (initialSettings) {
      applySettings(initialSettings);
      settingsOpen = initialSettings.firstRun || Boolean(initialSettings.error);
    } else settingsError = "Could not load Desktop settings.";
    window.frostpiDesktop.requestProjects();
    window.frostpiDesktop.requestResume();
    // Explicit local status read; checking and downloading stay user actions.
    void updateAction({ type: "read" });
    return () => {
      window.removeEventListener("keydown", handleShortcut);
      unsubscribeTransport(); unsubscribeProjects(); unsubscribeDialog(); unsubscribeResume(); unsubscribeSettings(); unsubscribeOpenSettings(); unsubscribeUpdates();
    };
  });

  function showSettings(target: DesktopSettingsTarget = "all"): void {
    launcherMode = null;
    settingsTarget = target;
    settingsOpen = true;
    void settingsAction({ type: "read" });
    void updateAction({ type: "read" });
  }

  function openLauncher(mode: LauncherMode): void {
    if (projects.projects.length === 0) return;
    if (projects.projects.length === 1) {
      const only = projects.projects[0]!;
      launcherMode = null;
      if (mode === "new") window.frostpiDesktop.createProjectSession(only.id, false);
      else window.frostpiDesktop.resumeProjectSession(only.id);
      return;
    }
    launcherMode = mode;
  }

  function backFromResume(): void {
    if (resumePicker) window.frostpiDesktop.respondDialog(resumePicker.id, null);
    else if (resume?.phase === "failed") window.frostpiDesktop.dismissResume(resume.id);
    launcherMode = "resume";
  }

  function applySettings(view: DesktopSettingsView): void {
    settingsView = view;
    applyDesktopTheme(readDesktopTheme(view.values));
    applyDesktopUiTypography(view.values);
    const family = view.values["editor.fontFamily"];
    const fallback = String(desktopSettingDefinitions["editor.fontFamily"]!.default);
    document.documentElement.style.setProperty("--vscode-editor-font-family", typeof family === "string" && family.trim() ? family : fallback);
  }

  async function settingsAction(action: DesktopSettingsAction): Promise<DesktopSettingsView | null> {
    settingsBusy = true;
    settingsError = "";
    try {
      const view = await window.frostpiDesktop.settings(action);
      // Import returns an editable preview; it must not change live typography before Save.
      if (action.type === "importVscode") settingsView = view;
      else applySettings(view);
      if (action.type === "useDefaults") settingsOpen = false;
      return view;
    } catch (error) {
      settingsError = error instanceof Error ? error.message : "The settings operation failed.";
      return null;
    } finally {
      settingsBusy = false;
    }
  }

  async function updateAction(action: DesktopUpdateAction): Promise<void> {
    updatesError = "";
    try {
      const view = await window.frostpiDesktop.updates(action);
      if (view) updatesView = view;
    } catch (error) {
      updatesError = error instanceof Error ? error.message : "The update operation failed.";
    }
  }

  function respond(value: string | null): void {
    if (request) window.frostpiDesktop.respondDialog(request.id, value);
  }

  function openDialog(element: HTMLDialogElement): { destroy(): void } {
    element.showModal();
    queueMicrotask(() => element.querySelector<HTMLInputElement>("input")?.focus());
    return { destroy: () => element.close() };
  }
</script>

<DesktopShell view={projects} sessions={projectSessions} allSessions={$presentationStore.sessions}
  activeSessionId={$presentationStore.activeSessionId} {resume}
  error={!settingsOpen ? settingsError : ""}
  onproject={(id) => { launcherMode = null; window.frostpiDesktop.selectProject(id); }}
  onadd={() => window.frostpiDesktop.addProject()}
  onremove={(id) => window.frostpiDesktop.removeProject(id)}
  onmove={(id, index) => window.frostpiDesktop.moveProject(id, index)}
  onaction={(id, action) => window.frostpiDesktop.projectAction(id, action)}
  onsettings={showSettings}
  {theme} themeBusy={settingsBusy}
  ontheme={() => settingsAction({ type: "setTheme", theme: desktopThemes[theme].toggleTo })}
  onsidebar={(layout) => window.frostpiDesktop.setSidebar(layout)}
  onsession={(id) => { launcherMode = null; postToHost({ type: "activateSession", sessionId: id }); }}
  onnewprojectsession={(id) => { launcherMode = null; window.frostpiDesktop.createProjectSession(id, false); }}
  onlaunch={openLauncher}
  onstopsession={(id) => postToHost({ type: "stopSession", sessionId: id })}
  onrestartsession={(id) => postToHost({ type: "restartSession", sessionId: id })}
  onclosesession={(id) => postToHost({ type: "closeSession", sessionId: id })}
  onresume={(id) => { launcherMode = null; window.frostpiDesktop.showResume(id); }}>
  <div class="desktop-client" inert={transportBlocked}>
    <ClientApp localComposerCommands={commands} capabilities={DESKTOP_CLIENT_UI_CAPABILITIES} sidebarSessions={projectSessions} />
  </div>
  {#if transportBlocked}
    <section class="transport-limit" role="alert" aria-label="Desktop display limit">
      <h2>This session exceeds Desktop's 32 MiB display limit.</h2>
      <p>Choose another session or create a new one. Pi processes keep running and saved history is unchanged.</p>
      <button type="button" onclick={() => postToHost({ type: "createSession" })}>New session</button>
    </section>
  {/if}
  {#if launcherMode && !resume?.visible && !transportBlocked && projects.projects.length > 0}
    <SessionLauncherOverlay
      mode={launcherMode}
      projects={projects.projects}
      activeProjectId={projects.activeProjectId}
      activity={projects.navigation?.activity}
      oncreate={(projectId, ephemeral) => { launcherMode = null; window.frostpiDesktop.createProjectSession(projectId, ephemeral); }}
      onresume={(projectId) => { launcherMode = null; window.frostpiDesktop.resumeProjectSession(projectId); }}
      onclose={() => (launcherMode = null)}
    />
  {/if}
  {#if resume?.visible}
    <ResumeOverlay view={resume} picker={resumePicker}
      onrespond={(id, value) => window.frostpiDesktop.respondDialog(id, value)}
      onretry={() => resume?.projectId ? window.frostpiDesktop.resumeProjectSession(resume.projectId) : postToHost({ type: "resumeSession" })}
      ondismiss={() => resume && window.frostpiDesktop.dismissResume(resume.id)}
      onback={projects.projects.length > 1 ? backFromResume : undefined} />
  {/if}
</DesktopShell>

{#if settingsOpen && settingsView}
  <SettingsPanel view={settingsView} projects={projects.projects} target={settingsTarget} busy={settingsBusy} error={settingsError}
    updateView={updatesView} updateError={updatesError} onaction={settingsAction} onupdate={(action) => void updateAction(action)}
    onclose={() => settingsOpen = false} />
{/if}

{#if request && request.id !== resume?.pickerId}
  <dialog use:openDialog aria-labelledby="desktop-dialog-title" oncancel={(event) => { event.preventDefault(); respond(null); }}>
    <h2 id="desktop-dialog-title">{request.title}</h2>
    {#if request.kind === "input"}<p>{request.prompt}</p>{/if}
    <form onsubmit={(event) => { event.preventDefault(); if (request?.kind === "input") respond(input); }}>
      <input aria-label={request.kind === "pick" ? "Search choices" : request.title} aria-invalid={request.kind === "input" && Boolean(request.error)} placeholder={request.placeholder} bind:value={input} />
      {#if request.kind === "input" && request.error}<p role="alert">{request.error}</p>{/if}
      {#if request.kind === "pick"}
        <div class="choices">
          {#each visibleItems as item (item.id)}
            {#if item.separator}<h3>{item.label}</h3>{:else}
              <button type="button" onclick={() => respond(item.id)}><strong><VscodeLabel label={item.label} /></strong>{#if item.description}<span><VscodeLabel label={item.description} /></span>{/if}{#if item.detail}<small><VscodeLabel label={item.detail} /></small>{/if}</button>
            {/if}
          {/each}
        </div>
      {/if}
      <footer><button type="button" onclick={() => respond(null)}>Cancel</button>{#if request.kind === "input"}<button type="submit">Continue</button>{/if}</footer>
    </form>
  </dialog>
{/if}

<style>
  .desktop-client { display: contents; }
  .desktop-client[inert] :global(.frostpi-root) { opacity: 0; }
  .transport-limit { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; background: var(--frost-surface); text-align: center; }
  .transport-limit h2 { font-size: var(--font-size-ui); }
  .transport-limit p { max-width: 480px; color: var(--frost-muted); }
  .transport-limit button { padding: 8px 12px; border: 1px solid var(--frost-border); border-radius: 5px; background: var(--frost-secondary-bg); cursor: pointer; transition: background 120ms ease; }
  .transport-limit button:hover { background: var(--frost-secondary-hover); }

  dialog { margin: auto; width: min(650px, calc(100vw - 30px)); max-height: 85vh; padding: 16px; border: 1px solid var(--frost-border); border-radius: 10px; color: var(--frost-text); background: var(--frost-surface-raised); box-shadow: var(--frost-shadow); font-family: var(--font-ui); }
  dialog::backdrop { background: rgba(0, 0, 0, .5); backdrop-filter: blur(2px); }
  dialog h2 { margin: 0 0 12px; }
  dialog p { color: var(--frost-muted); margin-bottom: 8px; }
  dialog input { width: 100%; padding: 8px 10px; border: 1px solid var(--frost-input-border); border-radius: 6px; background: var(--frost-input-bg); transition: border-color 120ms ease; }
  dialog input:focus { outline: none; border-color: var(--frost-focus); }
  .choices { max-height: 55vh; overflow: auto; margin-top: 10px; }
  .choices h3 { font-size: var(--font-size-detail); padding: 8px 0; color: var(--frost-muted); }
  .choices button { display: grid; gap: 4px; width: 100%; text-align: left; padding: 8px; border-radius: 5px; background: transparent; cursor: pointer; transition: background 120ms ease; }
  .choices button:hover { background: var(--frost-hover); }
  .choices span, .choices small { color: var(--frost-muted); overflow-wrap: anywhere; }
  footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  footer button { padding: 7px 12px; border: 1px solid var(--frost-border); border-radius: 5px; background: var(--frost-secondary-bg); cursor: pointer; transition: background 120ms ease; }
  footer button:hover { background: var(--frost-secondary-hover); }
</style>
