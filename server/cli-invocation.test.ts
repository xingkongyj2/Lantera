import { describe, expect, it } from "vitest";

import { cliCommand, cliPrefix } from "./cli-invocation.ts";

describe("cliPrefix", () => {
  it("prints commands the way the CLI was started", () => {
    expect(cliPrefix({}, "/home/me/.npm/_npx/1a2b/node_modules/openmausbot/dist-server/lantera.js")).toBe("npx lantera");
    expect(cliPrefix({ npm_command: "exec" }, "/repo/node_modules/vitest/vitest.mjs"), "another tool run by npx").toBe("lantera");
    expect(cliPrefix({ npm_lifecycle_event: "omb" }, "/repo/server/lantera.ts")).toBe("pnpm omb");
    expect(cliPrefix({ OMB_CLI_PREFIX: "docker compose exec omb lantera" }, "/app/dist-server/lantera.js")).toBe("docker compose exec omb lantera");
    expect(cliPrefix({}, "/usr/lib/node_modules/openmausbot/dist-server/lantera.js")).toBe("lantera");
    expect(cliCommand("pair", {}, "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\9\\node_modules\\openmausbot\\x.js")).toBe("npx lantera pair");
  });
});
