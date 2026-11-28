export interface PhoneBackPlace {
  calendar: boolean;
  drawerOpen: boolean;
  panelOpen: boolean;
  preview: boolean;
  mcpOpen?: boolean;
  drawerSteps: number;
}

export type PhoneBackStep = "calendar" | "drawer" | "panels" | "mcp";

export function phoneBackSteps(place: PhoneBackPlace): number {
  return (place.calendar ? 1 : 0) + (place.panelOpen || place.preview ? 1 : 0) + place.drawerSteps;
}

export function phoneBackStep(place: PhoneBackPlace): PhoneBackStep {
  if (place.calendar) return "calendar";
  if (place.drawerOpen) return "drawer";
  if (place.panelOpen || place.preview) return "panels";
  return place.mcpOpen && place.drawerSteps > 0 ? "mcp" : "drawer";
}
