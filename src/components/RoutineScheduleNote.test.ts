import { describe, expect, it } from "vitest";
import { schedulePlace } from "./RoutineScheduleNote";

describe("where a routine runs, said where it is scheduled", () => {
  it("runs on this computer locally, or on the server remotely", () => {
    expect(schedulePlace({ local: false })).toEqual({ kind: "server" });
    expect(schedulePlace({ local: true })).toEqual({ kind: "local" });
  });
});
