// Where this computer can be reached and what it is called there. Binds nothing and runs nothing.
import { networkInterfaces } from "node:os";
import { delimiter } from "node:path";

/** Interfaces that tunnel, bridge, virtualize or mesh. Their addresses stay
 * listed (a 节点小宝 virtual address is what an off-network phone dials, and a
 * Hyper-V external switch moves the PC's real address onto "vEthernet (…)")
 * but never first. Matched by name, case-insensitively, because that is all Node reports. */
const VIRTUAL_INTERFACE =
  /^(utun|tun|tap|bridge|br-|vmnet|vboxnet|virbr|veth|docker|cni|flannel|lxc|lxd|zt|wg|jdxb|owjdxb|iepose|awdl|llw|feth|anpi)|vethernet|virtual|vmware|hyper-v|wsl|zerotier|wintun|节点小宝|vpn|loopback|bluetooth/i;

/** The networks a phone is actually standing on: macOS en0/en1, Linux
 * eth0/enp3s0/eno1/wlan0/wlp2s0, Windows "Wi-Fi", "Ethernet 2", and the
 * German/Chinese "WLAN". */
const PHYSICAL_INTERFACE = /^(en|eth|wl)[a-z0-9]*$|^(wi-?fi|wlan|ethernet)\b/i;

const interfaceRank = (name: string): number => {
  if (VIRTUAL_INTERFACE.test(name)) return 2;
  if (PHYSICAL_INTERFACE.test(name)) return 0;
  return 1;
};

/** Link-local (169.254/16) and proxy Fake-IP (198.18/15) are dropped. */
export function lanAddresses(interfaces = networkInterfaces()): string[] {
  return lanInterfaces(interfaces).map((entry) => entry.address);
}

/** The name is what Windows calls the adapter ("Wi-Fi"), used to ask whether
 * Windows has that network down as Public. */
export function lanInterfaces(interfaces = networkInterfaces()): Array<{ name: string; address: string }> {
  const found: Array<{ rank: number; name: string; address: string }> = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      if (entry.address.startsWith("198.18.") || entry.address.startsWith("198.19.")) continue;
      found.push({ rank: interfaceRank(name), name, address: entry.address });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ name, address }) => ({ name, address }));
}

/** Configured 节点小宝 address (`10.20.30.2` or `https://xxx.iepose.cn`), set by the desktop app when the person turns
 * 节点小宝 on; this process never launches 节点小宝. */
let currentJdxbAddress: string | null = null;

export function jdxbAddress(): string | null {
  return currentJdxbAddress;
}

export function setJdxbAddress(address: string | null): void {
  currentJdxbAddress = address;
}

/** Returns the active 节点小宝 IPv4 address if one is configured or present in the CGNAT virtual range (100.64/10). */
export function jdxbVirtualAddress(addresses: string[] = lanAddresses(), configured: string | null = currentJdxbAddress): string | null {
  if (configured && !/^https?:\/\//i.test(configured)) return configured;
  for (const address of addresses) {
    const [first, second] = address.split(".").map(Number);
    if (first === 100 && second >= 64 && second <= 127) return address;
  }
  return null;
}

export const searchPath = (): string =>
  [process.env.PATH ?? "", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
    .filter(Boolean)
    .join(delimiter);
