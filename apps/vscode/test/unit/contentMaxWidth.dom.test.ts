import { afterEach, describe, expect, it } from "vitest";
import { BRIDGE_VERSION } from "$shared/bridge/bridgeVersion";
import { applyHostMessage } from "$ui/bridge/applyHostMessage";

describe("setContentMaxWidth", () => {
  afterEach(() => {
    document.documentElement.style.removeProperty("--content-max-width");
  });

  it("writes the host-validated length to the shared content column variable", () => {
    applyHostMessage({ type: "setContentMaxWidth", bridgeVersion: BRIDGE_VERSION, maxWidth: "960px" });
    expect(document.documentElement.style.getPropertyValue("--content-max-width")).toBe("960px");

    applyHostMessage({ type: "setContentMaxWidth", bridgeVersion: BRIDGE_VERSION, maxWidth: "75%" });
    expect(document.documentElement.style.getPropertyValue("--content-max-width")).toBe("75%");
  });
});
