import { describe, expect, it } from "vitest";

import { shouldStartPromptCompletion } from "../../src/ui/features/composer/completionPolicy.js";
import {
  leadingSlashCommandPattern,
  slashCommandLinePattern,
  slashCommandTokenPattern,
} from "../../src/ui/features/composer/slashCommandToken.js";

describe("slash command tokens", () => {
  it("starts completion for non-ASCII command names while they are typed", () => {
    expect(shouldStartPromptCompletion("/", 1)).toBe(true);
    expect(shouldStartPromptCompletion("/多", 2)).toBe(true);
    expect(shouldStartPromptCompletion("  /多个方案", 7)).toBe(true);
    expect(shouldStartPromptCompletion("/alpha beta", 11)).toBe(false);
    expect(shouldStartPromptCompletion("请用 /多个方案", 8)).toBe(false);
  });

  it("matches completion queries and command highlights with non-ASCII names", () => {
    expect("/多个".match(slashCommandTokenPattern)?.[0]).toBe("/多个");
    expect(slashCommandLinePattern.test("/多个方案")).toBe(true);
    expect(slashCommandLinePattern.test("/多个方案 请开始")).toBe(false);
    expect(leadingSlashCommandPattern.exec("  /多个方案 请开始")?.[1]).toBe("多个方案");
    expect(leadingSlashCommandPattern.exec("/alpha beta")?.[1]).toBe("alpha");
  });
});
