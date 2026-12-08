export const BROWSER_CONTROL_REFUSAL_TEXT =
  "Browser tools are paused while a person controls this browser. Wait for them to hand control back; do not try another browser or execution tool.";

export const PERSON_HOLDS_TAB_TEXT =
  "The person is using this tab. Wait until they hand control back.";

export function isBrowserControlRefusalMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  return text.includes(BROWSER_CONTROL_REFUSAL_TEXT)
    || text.includes(PERSON_HOLDS_TAB_TEXT)
    || /browser tools are paused while a person controls/i.test(text)
    || /the person is using this tab\.\s*wait until they hand control back/i.test(text);
}
