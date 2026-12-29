import { act, cleanup, fireEvent, render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderUsageDescriptor, ProviderUsageResult } from "@frostime/provider-usage";
import SessionMetrics from "$ui/shell/SessionMetrics.svelte";
import type { ProviderUsageSource } from "$ui/features/provider-usage/providerUsageSource";

const interval = 5 * 60 * 1_000;
const providers: readonly ProviderUsageDescriptor[] = [
  { providerId: "example", displayName: "Example", availability: "ready", source: "auth.json", reason: "" },
  { providerId: "other", displayName: "Other", availability: "ready", source: "auth.json", reason: "" },
];

function session(provider = "example") {
  return {
    status: "idle", isCompacting: false, model: { provider }, extensionStatuses: [],
    stats: {
      cost: 0, contextUsage: { percent: 5, tokens: 500, contextWindow: 10_000 },
      tokens: { input: 400, output: 100, cacheRead: 0, cacheWrite: 0, total: 500 },
      userMessages: 1, assistantMessages: 1, toolCalls: 0,
    },
  } as never;
}

function snapshot(providerId: string, value: string): ProviderUsageResult {
  return { providerId, source: "auth.json", status: "ready", report: {
    providerId, providerName: providerId, capturedAt: 1_700_000_000_000,
    source: "synthetic", semantics: { kind: "api-key", label: "Balance" }, buckets: [],
    metrics: [{ id: "balance", label: "Balance", value }],
  } };
}

async function elapse(ms = 0): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("provider usage background refresh", () => {
  it("starts only after a click, updates while closed, reopens the latest result and stops on destruction", async () => {
    let requests = 0;
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>()
      .mockImplementation((scope) => Promise.resolve([snapshot(scope, `snapshot-${++requests}`)]));
    const listProviders = vi.fn(() => Promise.resolve(providers));
    const view = render(SessionMetrics, { session: session(), providerUsageSource: { listProviders, queryUsage } });
    await elapse(interval * 2);
    expect(listProviders).not.toHaveBeenCalled();
    expect(queryUsage).not.toHaveBeenCalled();

    const trigger = view.getByRole("button", { name: "Provider usage" });
    await fireEvent.click(trigger);
    await elapse();
    expect(view.getByText("snapshot-1")).not.toBeNull();
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    expect(view.queryByRole("dialog", { name: "Provider usage" })).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    await fireEvent.pointerDown(document.body);
    await elapse(interval - 1);
    expect(requests).toBe(1);
    await elapse(1);
    expect(requests).toBe(2);
    expect(queryUsage.mock.calls[1]![2]).toEqual({ refresh: true });
    expect(document.activeElement).toBe(trigger);

    await fireEvent.click(trigger);
    await elapse();
    expect(view.getByRole("dialog", { name: "Provider usage" })).not.toBeNull();
    expect(view.getByText("snapshot-2")).not.toBeNull();
    expect(view.queryByText("snapshot-1")).toBeNull();
    expect(requests).toBe(2);
    view.unmount();
    await elapse(interval * 2);
    expect(requests).toBe(2);
  });

  it("waits for completion, lets manual Refresh replace a background query and ignores its late result", async () => {
    let complete!: (results: readonly ProviderUsageResult[]) => void;
    let requests = 0;
    const signals: AbortSignal[] = [];
    const queryUsage: ProviderUsageSource["queryUsage"] = (scope, signal) => {
      signals.push(signal);
      requests++;
      if (requests === 2 || requests === 4) return new Promise((resolve) => { complete = resolve; });
      return Promise.resolve([snapshot(scope, `snapshot-${requests}`)]);
    };
    const view = render(SessionMetrics, {
      session: session(), providerUsageSource: { listProviders: () => Promise.resolve(providers), queryUsage },
    });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse(interval);
    expect(requests).toBe(2);
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    expect(signals[1]!.aborted).toBe(false);
    await elapse(interval * 3);
    expect(requests).toBe(2);
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse();
    expect(signals[1]!.aborted).toBe(false);
    await fireEvent.click(view.getByRole("button", { name: "Restart query" }));
    await elapse();
    expect(signals[1]!.aborted).toBe(true);
    expect(view.getByText("snapshot-3")).not.toBeNull();
    complete([snapshot("example", "late-result")]);
    await elapse();
    expect(view.queryByText("late-result")).toBeNull();
    await elapse(interval);
    expect(requests).toBe(4);
    view.unmount();
    expect(signals[3]!.aborted).toBe(true);
  });

  it("polls only the selected scope, including all, and replaces it when the active provider changes", async () => {
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>()
      .mockImplementation((scope) => Promise.resolve(
        (scope === "all" ? providers.map((provider) => provider.providerId) : [scope])
          .map((providerId) => snapshot(providerId, `scope-${providerId}`)),
      ));
    const providerUsageSource = { listProviders: () => Promise.resolve(providers), queryUsage };
    const view = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse();
    await fireEvent.click(view.getByRole("button", { name: "Provider: Example" }));
    await fireEvent.click(view.getByRole("option", { name: "Other" }));
    await elapse();
    await elapse(interval);
    expect(queryUsage.mock.calls.map(([scope]) => scope)).toEqual(["example", "other", "other"]);
    await fireEvent.click(view.getByRole("button", { name: "Provider: Other" }));
    await fireEvent.click(view.getByRole("option", { name: "All configured providers" }));
    await elapse();
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    await elapse(interval);
    expect(queryUsage.mock.lastCall![0]).toBe("all");
    const beforeSwitch = queryUsage.mock.calls.length;
    await view.rerender({ session: session("other"), providerUsageSource });
    await elapse(interval);
    expect(queryUsage.mock.calls.slice(beforeSwitch).map(([scope]) => scope)).toEqual(["other"]);
    expect(view.queryByRole("dialog", { name: "Provider usage" })).toBeNull();
  });

  it("clears failed snapshots, does not retry early and recovers on the normal interval", async () => {
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>()
      .mockResolvedValueOnce([snapshot("example", "old-success")])
      .mockRejectedValueOnce(new Error("private transport detail"))
      .mockResolvedValue([snapshot("example", "recovered")]);
    const view = render(SessionMetrics, {
      session: session(), providerUsageSource: { listProviders: () => Promise.resolve(providers), queryUsage },
    });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse();
    expect(view.getByText("old-success")).not.toBeNull();
    await elapse(interval);
    expect(view.queryByText("old-success")).toBeNull();
    expect(view.getByText(/Could not retrieve usage/)).not.toBeNull();
    expect(view.queryByText("private transport detail")).toBeNull();
    await elapse(interval - 1);
    expect(queryUsage).toHaveBeenCalledTimes(2);
    await elapse(1);
    expect(view.getByText("recovered")).not.toBeNull();
  });

  it("explains an empty all scope after credentials disappear and resumes querying when they return", async () => {
    let configured = true;
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>()
      .mockImplementation((scope) => Promise.resolve(providers
        .filter((provider) => scope === "all" || provider.providerId === scope)
        .map((provider) => snapshot(provider.providerId, "available"))));
    const providerUsageSource: ProviderUsageSource = {
      listProviders: () => Promise.resolve(configured ? providers : providers.map((provider) => ({
        ...provider, availability: "unavailable", source: "not-configured", reason: "No saved credentials.",
      }))),
      queryUsage,
    };
    const view = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse();
    await fireEvent.click(view.getByRole("button", { name: "Provider: Example" }));
    await fireEvent.click(view.getByRole("option", { name: "All configured providers" }));
    await elapse();
    await fireEvent.click(view.getByRole("button", { name: "Close provider usage" }));
    const beforeLoss = queryUsage.mock.calls.length;
    configured = false;
    await elapse(interval);
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    expect(view.getByText("No supported providers are configured.")).not.toBeNull();
    expect(queryUsage).toHaveBeenCalledTimes(beforeLoss);
    configured = true;
    await elapse(interval);
    expect(queryUsage).toHaveBeenCalledTimes(beforeLoss + 1);
    expect(queryUsage.mock.lastCall![0]).toBe("all");
  });

  it("rechecks credentials without querying unavailable or unsupported providers", async () => {
    let available = false;
    const queryUsage = vi.fn<ProviderUsageSource["queryUsage"]>()
      .mockResolvedValue([snapshot("example", "now-ready")]);
    const providerUsageSource: ProviderUsageSource = {
      listProviders: () => Promise.resolve(available ? providers : [{
        ...providers[0]!, availability: "unavailable", source: "not-configured", reason: "No saved credentials.",
      }]),
      queryUsage,
    };
    const view = render(SessionMetrics, { session: session(), providerUsageSource });
    await fireEvent.click(view.getByRole("button", { name: "Provider usage" }));
    await elapse(interval * 2);
    expect(queryUsage).not.toHaveBeenCalled();
    available = true;
    await elapse(interval);
    expect(view.getByText("now-ready")).not.toBeNull();
    await view.rerender({ session: session("unsupported"), providerUsageSource });
    await elapse(interval * 2);
    expect(queryUsage).toHaveBeenCalledTimes(1);
    expect(view.getByText(/not supported for unsupported/)).not.toBeNull();
  });
});
