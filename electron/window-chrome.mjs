/** On Windows titleBarStyle "hidden" without titleBarOverlay removes the caption buttons too, so the renderer draws them:
 * the WCO overlay API cannot style hover. */
/** The canvas colour a window paints before the renderer loads: the light or dark theme's, so neither flashes the other. */
export function windowBackground(prefersDark) {
  return prefersDark ? "#121212" : "#f5f4f2";
}

/** macOS: where the traffic lights (14px) sit. Inset into the sidebar's 54px top header by default (vertical centre
 * 27px); in the 28px top bar only when framed. */
export const TRAFFIC_LIGHTS = { framed: { x: 12, y: 7 }, unframed: { x: 16, y: 20 } };

/** `frame`: whether the window draws its own top frame bar (off by default: content fills to the top on macOS). */
export function windowChromeOptions(platform, frame = false) {
  if (platform === "darwin") {
    return { titleBarStyle: "hiddenInset", trafficLightPosition: frame ? TRAFFIC_LIGHTS.framed : TRAFFIC_LIGHTS.unframed };
  }
  if (platform === "win32") {
    return frame ? { titleBarStyle: "hidden" } : {};
  }
  return {};
}
