import { expect, it, vi } from "vitest";

import { testCliBinary } from "./cli-probe.ts";
import { KimiAgentDriver } from "./drivers/acp/kimi.ts";
import { QwenAgentDriver } from "./drivers/acp/qwen.ts";

const FULL_PROCESS_TABLE_CLI = "omb-eagain-cli-for-this-test";

const PROBED_VERSIONS: Record<string, string> = {
  "omb-kimi-acp-exe": "kimi.EXE 2.5.3\n",
  "omb-kimi-acp-upper": "KIMI.EXE 2.5.3\n",
  "omb-kimi-acp-other": "other-cli 1.0\n",
};
const KimiWithVersion = { ...KimiAgentDriver, metadata: { ...KimiAgentDriver.metadata, cliVersion: /^kimi(?:\.exe)?\b/i } };
const QwenWithStandalone = {
  ...QwenAgentDriver,
  install: { ...QwenAgentDriver.install!, standalone: { tool: "qwen", version: "1.0.0", url: "https://example.invalid/qwen.tar.gz", sha256: "0".repeat(64), bin: "qwen" } as never },
};

vi.mock("./procs.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./procs.ts")>();
  const execCli: typeof actual.execCli = (cli, args, opts, cb) => {
    const version = PROBED_VERSIONS[cli];
    if (version !== undefined) return cb(null, version);
    if (cli !== FULL_PROCESS_TABLE_CLI) return actual.execCli(cli, args, opts, cb);
    cb(Object.assign(new Error(`spawn ${cli} EAGAIN`), { code: "EAGAIN" }), "");
  };
  return { ...actual, execCli };
});

it("offers the install steps for a CLI that is missing, without the server-only download pins", async () => {
  const result = await testCliBinary("omb-missing-cli-for-this-test", QwenWithStandalone);
  expect(result.ok).toBe(false);
  expect(result.install?.command).toEqual(QwenAgentDriver.install?.command);
  expect(QwenWithStandalone.install?.standalone).toBeDefined();
  expect(result.install).not.toHaveProperty("standalone");
});

it("offers no install for a CLI that could not start because the machine is out of processes", async () => {
  const result = await testCliBinary(FULL_PROCESS_TABLE_CLI, QwenAgentDriver);
  expect(result.ok).toBe(false);
  expect(result.message).toContain("There is no room to start another program (EAGAIN)");
  expect(result).not.toHaveProperty("install");
});

it.each([
  ["omb-kimi-acp-exe", "kimi.EXE 2.5.3"],
  ["omb-kimi-acp-upper", "KIMI.EXE 2.5.3"],
])("accepts %s answering --version as %s (Windows keeps the file name's extension and case)", async (cli, version) => {
  expect(await testCliBinary(cli, KimiWithVersion)).toEqual({ ok: true, version });
});

it("still rejects another program answering --version through kimi's path", async () => {
  const result = await testCliBinary("omb-kimi-acp-other", KimiWithVersion);
  expect(result.ok).toBe(false);
  expect(result.message).toBe("`omb-kimi-acp-other` is not Kimi's CLI: it answered --version as another program.");
});
