import type { RpcCommandDescriptor } from "@frostime/pi-rpc";

export type SlashCommandGroupId = "frostpi" | "prompt" | "extension" | "skill" | "other";

export interface SlashCommandGroupInfo {
  id: SlashCommandGroupId;
  label: string;
}

/**
 * Default browsing priority when slash-command match scores tie. The order is
 * also the section-name prefix order used by the CodeMirror completion menu.
 */
export const SLASH_COMMAND_GROUPS: readonly SlashCommandGroupInfo[] = [
  { id: "frostpi", label: "FrostPi" },
  { id: "prompt", label: "Prompt" },
  { id: "extension", label: "Extension" },
  { id: "skill", label: "Skill" },
  { id: "other", label: "Other" },
];

const GROUP_INFO = new Map(SLASH_COMMAND_GROUPS.map((group) => [group.id, group]));

export function slashCommandGroupId(command: Pick<RpcCommandDescriptor, "source">): SlashCommandGroupId {
  switch (command.source) {
    case "frostpi":
      return "frostpi";
    case "prompt":
      return "prompt";
    case "extension":
      return "extension";
    case "skill":
      return "skill";
    default:
      return "other";
  }
}

export function slashCommandGroupInfo(id: SlashCommandGroupId): SlashCommandGroupInfo {
  const info = GROUP_INFO.get(id);
  if (!info) throw new Error(`Unknown slash command group: ${id}`);
  return info;
}
