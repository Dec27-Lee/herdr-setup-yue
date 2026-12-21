// Pure helpers for source/preview bars. No imports from "herdr" or
// "gpui-base", so they stay testable under plain Node.

/** The page mode that should be shown: preview only for a previewable file
 *  whose tab asks for it; everything else is source. */
export function normalizeMode(mode, previewable) {
  return previewable && mode === "preview" ? "preview" : "source";
}

/** Text to hand to the markdown preview; missing or non-string input is empty. */
export function previewTextOf(text) {
  return typeof text === "string" ? text : "";
}
