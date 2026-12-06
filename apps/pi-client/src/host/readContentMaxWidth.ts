import { frostPiSettingDefaults as defaults } from "../core/configuration/frostPiSettingDefaults.generated.js";

interface ConfigurationReader {
  get<T>(section: string, defaultValue: T): T;
}

const MAX_WIDTH_PATTERN = /^\d+(\.\d+)?(%|px|em|rem)$/;

/**
 * Reads `frostpi.conversation.maxWidth` as a validated CSS length for `--content-max-width`.
 * Hand-edited settings can bypass the schema pattern, so the reader falls back to the
 * default instead of passing an arbitrary CSS value into the Webview.
 */
export function readContentMaxWidth(config: ConfigurationReader): string {
  const value = config.get<string>("conversation.maxWidth", defaults["conversation.maxWidth"]).trim();
  return MAX_WIDTH_PATTERN.test(value) ? value : defaults["conversation.maxWidth"];
}
