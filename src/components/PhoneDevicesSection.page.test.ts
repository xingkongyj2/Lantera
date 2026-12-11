import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanionState, PhoneSetupController } from "./PhoneSetupFlow";

const f = vi.hoisted(() => ({ state: null as object | null }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} } }) }));
vi.mock("./PhoneSetupFlow", () => ({
  companionBridge: () => ({}),
  companionAccountBridge: () => null,
  usePhoneSetupController: () => ({ state: f.state, busy: false, accountBusy: false, account: null, accountAct: () => undefined, act: vi.fn(), accountError: null, error: null, useLocal: vi.fn(), start: vi.fn(), cancel: vi.fn(), refreshJdxb: vi.fn() }),
  PhoneSetupFlowView: () => "PAIRING_CODE_VIEW",
  companionAccountActionError: () => null,
  loadCompanionBridgeState: () => null,
  shouldHydrateCompanionEmail: () => false,
}));
import { OpenCodeRow, PairPhoneSteps, reachLine } from "./PhoneDevicesSection";

const off = { on: false, since: null };
const NOV_7 = new Date(2026, 10, 7).getTime();
const routes = (on: Partial<Record<"wifi" | "relay" | "jdxb" | "https", boolean>> = {}) => ({
  wifi: on.wifi ? { on: true, since: NOV_7 } : off,
  relay: on.relay ? { on: true, since: NOV_7 } : off,
  jdxb: on.jdxb ? { on: true, since: NOV_7, address: "10.20.30.2" } : off,
  https: on.https ? { on: true, since: NOV_7 } : off,
});
const state = (overrides: Partial<CompanionState> = {}): CompanionState => ({ enabled: false, keepAwake: false, port: 8810, devices: [], pairing: null, routes: routes(), notices: [], ...overrides });
const c = () => ({ busy: false, accountBusy: false, account: null, accountError: null, act: vi.fn(), useLocal: vi.fn(), start: vi.fn(), cancel: vi.fn(), refreshJdxb: vi.fn() }) as unknown as PhoneSetupController;

beforeEach(() => {
  f.state = state();
});

describe("Add a phone's steps", () => {
  const steps = (overrides: Partial<CompanionState> = {}) =>
    renderToStaticMarkup(createElement(PairPhoneSteps, { c: c(), state: state(overrides), codeView: "PAIRING_CODE_VIEW" })).replaceAll("&#x27;", "'");

  it("asks how the phone will reach this computer, as two ways it may pick both of, Same Wi-Fi first, before anything listens", () => {
    const html = steps();
    expect(html).toContain("How will your phone reach this computer?");
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    const input = (route: string) => html.match(new RegExp(`<input[^>]*value="${route}"[^>]*>`))![0];
    expect(input("wifi")).toContain('checked=""');
    expect(input("relay"), "signed out: Anywhere can't be picked yet, and says why").toContain('disabled=""');
    expect(input("relay")).not.toContain('checked=""');
    expect(html).toContain("Needs a free MausBot sign-in.");
    expect(html).not.toContain('type="radio"');
    expect(html).toContain(">Turn on and show code<");
    expect(html).toContain("You can turn these off any time in Devices.");
    expect(html).not.toContain(">Cancel<");
    expect(html).not.toContain("PAIRING_CODE_VIEW");
  });

  it("goes straight to the code when a way in is already on", () => {
    expect(steps({ routes: routes({ wifi: true }) })).toBe("PAIRING_CODE_VIEW");
  });
});

describe("route words", () => {
  it("reads the reach line in plain words", () => {
    expect(reachLine({ routes: routes() })).toBe("No way in is on yet.");
    expect(reachLine({ routes: routes({ jdxb: true, relay: true }) })).toBe("Reaches this computer on your private network and anywhere through MausBot.");
    expect(reachLine({ routes: routes({ wifi: true }) })).toBe("Reaches this computer on the same Wi-Fi.");
  });
});

describe("open pairing codes", () => {
  it("lists a code still open, until when it works, with Revoke", () => {
    const expiresAt = new Date(2026, 10, 7, 11, 14).getTime();
    const html = renderToStaticMarkup(createElement(OpenCodeRow, { c: c(), state: state({ pairing: { code: "123456", token: "omb_pair_x", expiresAt } }) }));
    expect(html).toMatch(/Pairing code open · works until 11:14/);
    expect(html).toContain(">Revoke<");
    expect(html).not.toContain("123456");
    expect(renderToStaticMarkup(createElement(OpenCodeRow, { c: c(), state: state() }))).toBe("");
  });
});
