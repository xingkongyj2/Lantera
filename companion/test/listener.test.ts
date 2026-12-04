import { delimiter } from "node:path";
import { describe, expect, it } from "vitest";

import { jdxbVirtualAddress, searchPath } from "../src/listener.ts";

describe("jdxbVirtualAddress", () => {
  it("prefers an explicitly configured 节点小宝 IP, else falls back to CGNAT 100.64/10", () => {
    expect(jdxbVirtualAddress(["192.168.1.20", "10.20.30.2"], "10.20.30.2")).toBe("10.20.30.2");
    expect(jdxbVirtualAddress(["192.168.1.20", "100.64.0.9"], null)).toBe("100.64.0.9");
    expect(jdxbVirtualAddress(["192.168.1.20"], "https://my-mac.iepose.cn")).toBeNull();
  });
});

describe("searchPath", () => {
  it("joins PATH with fallback directories using the platform delimiter", () => {
    const before = process.env.PATH;
    process.env.PATH = "/my/bin";
    try {
      const result = searchPath();
      expect(result).toBe(
        ["/my/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(delimiter),
      );
      expect(result).toContain(delimiter);
    } finally {
      if (before === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = before;
      }
    }
  });
});
