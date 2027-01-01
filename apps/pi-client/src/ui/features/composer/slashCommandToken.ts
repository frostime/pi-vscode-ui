/**
 * Token grammar for slash command names while they are typed in the Composer.
 * Pi command names come from extensions, skills and prompt templates, so any script is valid:
 * an ASCII-only class silently drops names such as `/多个方案` from completion triggering,
 * completion matching and command highlighting.
 */
const COMMAND_NAME_CHARS = String.raw`\p{L}\p{N}\p{M}_:#.-`;

/** Slash command token ending at the cursor. Unanchored: `CompletionContext.matchBefore` anchors it. */
export const slashCommandTokenPattern = new RegExp(String.raw`\/[${COMMAND_NAME_CHARS}]*`, "u");

/** Line prefix that holds only a slash command query (`/`, `/多`, ...). */
export const slashCommandLinePattern = new RegExp(String.raw`^\s*\/[${COMMAND_NAME_CHARS}]*$`, "u");

/** Leading slash command of a line; capture group 1 is the command name. */
export const leadingSlashCommandPattern = new RegExp(String.raw`^\s*\/([${COMMAND_NAME_CHARS}]+)`, "u");
