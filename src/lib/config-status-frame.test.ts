import { expect, it } from "vitest";
import { configStatusFromFrame, type ConfigStatusFrame } from "./config-status-frame";

const baseFrame: ConfigStatusFrame = {
  box: { configured: false }, vps: { configured: false, sshAlias: "" },
  rooms: { turnTimeoutMinutes: 10 }, localVm: { mode: "shared", maxInstances: 1 },
};

it("keeps person-paused bots and departments through a config broadcast", () => {
  const frame = { ...baseFrame, pausedByPerson: { bots: ["ada"], departments: ["Sales"] }, heldBots: ["ada", "bo"] };
  expect(configStatusFromFrame(frame)).toMatchObject({ pausedByPerson: frame.pausedByPerson, heldBots: frame.heldBots });
});

it("keeps empty pause lists after the person resumes the last bot or department", () => {
  const frame = { ...baseFrame, pausedByPerson: { bots: [], departments: [] }, heldBots: [] };
  expect(configStatusFromFrame(frame)).toMatchObject({ pausedByPerson: frame.pausedByPerson, heldBots: [] });
});

it("leaves older servers' missing pause fields absent", () => {
  const config = configStatusFromFrame(baseFrame);
  expect(config).not.toHaveProperty("pausedByPerson");
  expect(config).not.toHaveProperty("heldBots");
});
