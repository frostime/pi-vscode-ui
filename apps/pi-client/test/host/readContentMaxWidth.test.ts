import { describe, expect, it } from "vitest";

import { readContentMaxWidth } from "../../src/host/readContentMaxWidth.js";

describe("readContentMaxWidth", () => {
  it("keeps the full-width default when the setting is absent", () => {
    expect(readContentMaxWidth(settings({}))).toBe("100%");
  });

  it("accepts each supported unit", () => {
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "960px" }))).toBe("960px");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "48rem" }))).toBe("48rem");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "60em" }))).toBe("60em");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "75.5%" }))).toBe("75.5%");
  });

  it("falls back to the default for values the schema pattern would reject", () => {
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "calc(100% - 4rem)" }))).toBe("100%");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "url(https://example.invalid)" }))).toBe("100%");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "-4rem" }))).toBe("100%");
    expect(readContentMaxWidth(settings({ "conversation.maxWidth": "" }))).toBe("100%");
  });
});

function settings(values: Record<string, string>) {
  return {
    get<T>(section: string, defaultValue: T): T {
      return (values[section] ?? defaultValue) as T;
    },
  };
}
