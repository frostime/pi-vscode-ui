import { describe, expect, it } from "vitest";

import { readContentMaxWidth } from "../../src/host/readContentMaxWidth.js";

describe("readContentMaxWidth", () => {
  it("keeps the full-width default when the setting is absent", () => {
    expect(readContentMaxWidth(settings({}))).toBe("100%");
  });

  it("accepts pixels and percentages", () => {
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "960px" }))).toBe("960px");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "75.5%" }))).toBe("75.5%");
  });

  it.each([960, null, "48rem", "60em", "calc(100% - 16px)", "-4px", ""])("falls back for %j", (value) => {
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": value }))).toBe("100%");
  });
});

function settings(values: Record<string, unknown>) {
  return {
    get<T>(section: string, defaultValue: T): T {
      return (Object.hasOwn(values, section) ? values[section] : defaultValue) as T;
    },
  };
}
