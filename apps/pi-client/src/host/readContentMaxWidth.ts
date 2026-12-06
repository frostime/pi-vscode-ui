import { frostPiSettingDefinitions } from "../shared/configuration/frostPiSettingDefinitions.generated.js";

interface ConfigurationReader {
  get<T>(section: string, defaultValue: T): T;
}

const definition = frostPiSettingDefinitions["frostpi.conversation.maxWidth"];
const maxWidthPattern = new RegExp(definition.pattern);

/**
 * Reads `frostpi.conversation.maxWidth` as a validated CSS length for `--content-max-width`.
 * Hand-edited settings can bypass the schema pattern, so the reader falls back to the
 * default instead of passing an arbitrary CSS value into the Webview.
 */
export function readContentMaxWidth(config: ConfigurationReader): string {
  const value = config.get<unknown>("conversation.maxWidth", definition.default);
  return typeof value === "string" && maxWidthPattern.test(value) ? value : definition.default;
}
