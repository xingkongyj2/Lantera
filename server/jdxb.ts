// 节点小宝 (JDXB) CLI helper for `lantera serve --jdxb [IP|URL]`: resolves a 节点小宝 virtual private IP or HTTPS
// tunnel address, and explains setup steps when 节点小宝 is not ready yet.
import { networkInterfaces } from "node:os";

import { checkJdxb } from "../electron/jdxb-check.mjs";
import { JDXB_DOWNLOAD_URL, parseJdxbAddress, privateNetOrigin } from "../electron/private-network.mjs";

export interface JdxbStatus {
  address: string;
  https: boolean;
  addresses: string[];
  candidates: string[];
  lanCandidates: string[];
}

export type JdxbFailure =
  | "not-installed"
  | "not-running"
  | "needs-address"
  | "invalid-address";

export function explainJdxbFailure(reason: JdxbFailure, candidates: readonly string[] = []): string {
  switch (reason) {
    case "not-installed":
      return `节点小宝 is not installed (${JDXB_DOWNLOAD_URL}). Install 节点小宝 or pass an explicit address: --jdxb <virtual-ip|https://...>`;
    case "not-running":
      return "节点小宝 is installed but not running: open 节点小宝 and join your private network, then try again";
    case "invalid-address":
      return "enter a private IP (e.g. 10.20.30.2) or HTTPS 节点小宝 tunnel URL (e.g. https://my-mac.iepose.cn)";
    case "needs-address":
      return candidates.length > 0
        ? `multiple or ambiguous virtual addresses found (${candidates.join(", ")}): pass one explicitly with --jdxb <ip>`
        : "节点小宝 is running, but no virtual network IP was detected yet. Enable 异地组网 in 节点小宝 or pass --jdxb <virtual-ip|https://...>";
  }
}

export async function jdxbStatus(
  explicitAddress?: string,
  interfaces: () => ReturnType<typeof networkInterfaces> = networkInterfaces,
): Promise<{ status: JdxbStatus } | { failure: JdxbFailure; candidates: string[]; lanCandidates: string[] }> {
  if (explicitAddress && !parseJdxbAddress(explicitAddress)) {
    return { failure: "invalid-address", candidates: [], lanCandidates: [] };
  }
  const result = await checkJdxb({ savedAddress: explicitAddress ?? null, interfaces });
  if (result.state === "ready" && result.address) {
    return {
      status: {
        address: result.address,
        https: result.https,
        addresses: result.addresses,
        candidates: result.candidates,
        lanCandidates: result.lanCandidates,
      },
    };
  }
  return {
    failure: result.state as JdxbFailure,
    candidates: result.candidates,
    lanCandidates: result.lanCandidates,
  };
}

/** Env vars that tell the child server to expose itself over 节点小宝 on `port`. */
export function jdxbServeEnv(status: JdxbStatus, port: number): { origin: string; env: Record<string, string>; line: string } {
  const origin = privateNetOrigin(status.address, port)!;
  if (status.https) {
    return {
      origin,
      env: {
        OMB_PRIVATE_NET_NAME: new URL(origin).hostname,
        OMB_PRIVATE_NET_SERVED: origin,
      },
      line: `jdxb: serving via 节点小宝 HTTPS tunnel ${origin} → http://127.0.0.1:${port}`,
    };
  }
  return {
    origin,
    env: {
      OMB_PRIVATE_NET_NAME: status.address,
      OMB_PRIVATE_NET_ADDRESSES: status.address,
    },
    line: `jdxb: listening on ${origin} (private 节点小宝 network only)`,
  };
}
