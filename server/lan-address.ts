import type { Server } from "node:http";
import type { Socket } from "node:net";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";

import { jdxbInterfaceAddresses } from "../electron/private-network.mjs";
import { isPrivateHost } from "../shared/private-host.ts";

const cgnat = (address: string) => {
  const [a, b] = address.split(".").map(Number);
  return a === 100 && b >= 64 && b <= 127;
};

export interface ReachableAddresses {
  /** IPv4 addresses on the local network, home and office ranges before carrier-NAT ones. */
  lan: string[];
  /** This machine's 节点小宝 / virtual private-network IPv4 addresses. */
  jdxb: string[];
}

/** Read afresh on every call, so a new Wi-Fi network or DHCP lease shows up in the next code's link. */
export function reachableAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): ReachableAddresses {
  const { explicit, tunnel, lan: rawLan } = jdxbInterfaceAddresses(interfaces);
  const v4Only = (list: string[]) => list.filter((address) => !address.includes(":"));
  const lan = v4Only(rawLan).filter((address) => !cgnat(address));
  const shared = v4Only(rawLan).filter(cgnat);
  const jdxb = [...v4Only(explicit), ...v4Only(tunnel).filter((address) => !explicit.includes(address))];
  return { lan: [...lan, ...shared], jdxb };
}

const plain = (address: string | undefined) => (address ?? "").replace(/^::ffff:/i, "");

/** Both ends of a connection on a network the person runs: a LAN listener answers nobody on the open internet. */
export function privateConnection(localAddress: string | undefined, remoteAddress: string | undefined): boolean {
  return isPrivateHost(plain(localAddress)) && isPrivateHost(plain(remoteAddress));
}

/** Where the server listens: loopback, or with OMB_LAN=1 every IPv4 address with each connection held to private ends,
 * so a new Wi-Fi network or DHCP lease needs no restart. */
export function listenHost(server: Server, env: NodeJS.ProcessEnv = process.env): string {
  if (env.OMB_LAN !== "1") return "127.0.0.1";
  server.on("connection", (socket: Socket) => {
    if (!privateConnection(socket.localAddress, socket.remoteAddress)) socket.destroy();
  });
  return "0.0.0.0";
}

/** With OMB_LAN=1, the address other devices on this network use, read afresh for each link; else null. */
export function lanUrl(port: number, env: NodeJS.ProcessEnv = process.env, addresses: () => ReachableAddresses = reachableAddresses): string | null {
  if (env.OMB_LAN !== "1") return null;
  const address = addresses().lan[0];
  return address ? `http://${address}:${port}` : null;
}
