import { describe, expect, it } from "vitest";

import { qwenApprovalArgs } from "./qwen.ts";

describe("qwenApprovalArgs", () => {
  it("passes each level through as the CLI's own flag", () => {
    expect(qwenApprovalArgs(false, "ask")).toEqual([]);
    expect(qwenApprovalArgs(false, undefined)).toEqual([]);
    expect(qwenApprovalArgs(false, "edits")).toEqual(["--approval-mode", "auto-edit"]);
    expect(qwenApprovalArgs(false, "auto")).toEqual(["--approval-mode", "auto"]);
    expect(qwenApprovalArgs(true, "full")).toEqual(["--yolo"]);
    expect(qwenApprovalArgs(true, "ask")).toEqual(["--yolo"]);
    expect(qwenApprovalArgs(true, undefined)).toEqual(["--yolo"]);
  });
});
