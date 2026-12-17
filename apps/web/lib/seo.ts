/**
 * Serialize JSON-LD safely for inline script tags. Escaping `<` prevents a
 * value from closing the script element early.
 */
export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
