/** The panel's frame is on screen while its chunk is still on its way, so the panel that replaces it must not slide in
 * a second time. */
let frameShown: string | null = null;

export function rememberPanelFrameShown(botId: string): void {
  frameShown = botId;
}

export function takePanelFrameShown(botId: string): boolean {
  if (frameShown !== botId) return false;
  frameShown = null;
  return true;
}
