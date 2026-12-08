// `pnpm dev:server`: the harness from a source checkout, whose UI reaches it through Vite's dev proxy in a browser on
// this machine. OMB_DEV_TRUST_LOCAL_BROWSER=0 tries the sign-in a self-hosted server asks a browser for.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { superviseServer } from "./server-launcher.ts";

process.env.OMB_DEV_TRUST_LOCAL_BROWSER ??= "1";

if (process.env.LANTERA_DEV_SERVER_CHILD === "1") {
  await import("./index.ts");
} else {
  const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
  const code = await superviseServer(() =>
    spawn(process.execPath, [...process.execArgv, entry], {
      env: { ...process.env, LANTERA_DEV_SERVER_CHILD: "1" },
      stdio: "inherit",
      windowsHide: true,
    }),
  );
  if (code !== 0) process.exit(code);
}
