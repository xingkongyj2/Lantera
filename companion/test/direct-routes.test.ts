import { afterEach, describe, expect, it } from "vitest";

import { jdxbAddress } from "../src/listener.ts";
import { acceptsConnection, directRoutesFromEnv, isJdxbAddress, isPrivateLanAddress, jdxbInterfaceAddresses, routedAddresses, setDirectRoutes } from "../src/direct-routes.ts";

const iface = (address: string, family: "IPv4" | "IPv6" = "IPv4") => ({ address, family, internal: false, netmask: "", mac: "", cidr: null }) as never;
const macJdxb = jdxbInterfaceAddresses({ en0: [iface("192.168.1.4")], utun4: [iface("10.20.30.2")] });

afterEach(() => {
  setDirectRoutes({ wifi: true, jdxb: false, jdxbAddress: null });
});

describe("direct ways in", () => {
  it("serves Same Wi-Fi alone when standing alone, and exactly what the desktop app lists otherwise", () => {
    expect(directRoutesFromEnv({})).toEqual({ wifi: true, jdxb: false, jdxbAddress: null });
    expect(directRoutesFromEnv({ OMB_COMPANION_ROUTES: "" })).toEqual({ wifi: false, jdxb: false, jdxbAddress: null });
    expect(directRoutesFromEnv({ OMB_COMPANION_ROUTES: "jdxb", OMB_COMPANION_JDXB_ADDRESS: "10.20.30.2" }))
      .toEqual({ wifi: false, jdxb: true, jdxbAddress: "10.20.30.2" });
    expect(jdxbAddress()).toBe("10.20.30.2");
  });

  it("forgets the 节点小宝 address while 节点小宝 is off, and refuses unsafe public HTTP values", () => {
    setDirectRoutes({ wifi: true, jdxb: false, jdxbAddress: "10.20.30.2" });
    expect(jdxbAddress()).toBeNull();
    expect(setDirectRoutes({ jdxb: true, jdxbAddress: "http://evil.example.com" }).jdxbAddress).toBe("10.20.30.2");
    expect(setDirectRoutes({ jdxb: true, jdxbAddress: "https://my-mac.iepose.cn" }).jdxbAddress).toBe("https://my-mac.iepose.cn");
  });

  it("finds 节点小宝 virtual addresses on TUN and 节点小宝 adapters while ignoring plain LAN", () => {
    expect(isJdxbAddress("10.20.30.2", macJdxb)).toBe(true);
    expect(isJdxbAddress("::ffff:10.20.30.2", macJdxb)).toBe(true);
    expect(isJdxbAddress("192.168.1.4", macJdxb)).toBe(false);
    expect(isJdxbAddress("100.80.0.9", jdxbInterfaceAddresses({ en0: [iface("100.80.0.9")] }))).toBe(false);
    expect(isJdxbAddress("100.70.0.1", jdxbInterfaceAddresses({ jdxb0: [iface("100.70.0.1")] }))).toBe(true);
    expect(isJdxbAddress("10.88.0.5", jdxbInterfaceAddresses({ "节点小宝": [iface("10.88.0.5")] }))).toBe(true);
  });

  it("calls only loopback, RFC 1918, link-local and fd00::/8 private", () => {
    for (const address of ["127.0.0.1", "10.0.0.2", "172.20.1.1", "192.168.1.4", "169.254.3.3", "fe80::1", "fd12::3", "::ffff:192.168.1.4"]) expect(isPrivateLanAddress(address)).toBe(true);
    for (const address of ["203.0.113.9", "100.80.0.9", "172.32.0.1", "8.8.8.8", "2001:db8::1"]) expect(isPrivateLanAddress(address)).toBe(false);
  });

  it("answers a connection only when both ends are private and its way in is on", () => {
    setDirectRoutes({ wifi: true, jdxb: false });
    expect(acceptsConnection("192.168.1.4", "192.168.1.20", undefined, macJdxb)).toBe(true);
    expect(acceptsConnection("192.168.1.4", "203.0.113.9", undefined, macJdxb)).toBe(false);
    expect(acceptsConnection("203.0.113.5", "198.51.100.7", undefined, macJdxb)).toBe(false);
    expect(acceptsConnection("10.20.30.2", "10.20.30.8", undefined, macJdxb)).toBe(false);
    setDirectRoutes({ wifi: false, jdxb: true });
    expect(acceptsConnection("10.20.30.2", "10.20.30.8", undefined, macJdxb)).toBe(true);
    expect(acceptsConnection("10.20.30.2", "203.0.113.9", undefined, macJdxb)).toBe(false);
    expect(acceptsConnection("192.168.1.4", "192.168.1.20", undefined, macJdxb)).toBe(false);
    expect(acceptsConnection("127.0.0.1", "127.0.0.1", undefined, macJdxb)).toBe(true);
    expect(acceptsConnection("127.0.0.1", "203.0.113.9", undefined, macJdxb)).toBe(false);
    expect(acceptsConnection(undefined, "192.168.1.20", undefined, macJdxb)).toBe(false);
  });

  it("offers the 节点小宝 address only with 节点小宝 on, and private LAN addresses only with Same Wi-Fi on", () => {
    const addresses = ["192.168.1.4", "10.20.30.2", "203.0.113.5"];
    expect(routedAddresses(addresses, { wifi: true, jdxb: false, jdxbAddress: null }, macJdxb)).toEqual(["192.168.1.4"]);
    expect(routedAddresses(addresses, { wifi: false, jdxb: true, jdxbAddress: null }, macJdxb)).toEqual(["10.20.30.2"]);
  });
});
