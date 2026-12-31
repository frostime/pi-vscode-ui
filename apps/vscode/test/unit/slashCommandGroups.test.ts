import { describe, expect, it } from "vitest";

import { SLASH_COMMAND_GROUPS, slashCommandGroupId } from "$ui/features/composer/slashCommandGroups.js";
import { slashCommandOptionClass, slashCommandSection } from "$ui/features/composer/slashCommandMenu.js";

describe("slash command groups", () => {
  it("maps known command sources and falls back to an other group", () => {
    expect(["frostpi", "prompt", "extension", "skill", "custom"].map((source) => slashCommandGroupId({ source })))
      .toEqual(["frostpi", "prompt", "extension", "skill", "other"]);
  });

  it("builds shared dynamic sections whose names preserve the default group order", () => {
    const sections = SLASH_COMMAND_GROUPS.map((group) =>
      slashCommandSection({ source: group.id === "other" ? "unknown" : group.id }));

    expect(sections.every((section) => section.rank === "dynamic")).toBe(true);
    expect(sections.map((section) => section.name)).toEqual([
      "0-frostpi",
      "1-prompt",
      "2-extension",
      "3-skill",
      "4-other",
    ]);
    expect(new Set(sections).size).toBe(SLASH_COMMAND_GROUPS.length);
    expect(slashCommandSection({ source: "prompt" })).toBe(slashCommandSection({ source: "prompt" }));
  });

  it("classifies only slash command options and keeps status rows unchanged", () => {
    const section = slashCommandSection({ source: "prompt" });

    expect(slashCommandOptionClass({ section })).toBe("frostpi-command-option frostpi-command-group-prompt");
    expect(slashCommandOptionClass({ type: "frostpi-status" })).toBe("frostpi-completion-status");
    expect(slashCommandOptionClass({})).toBe("");
  });
});
