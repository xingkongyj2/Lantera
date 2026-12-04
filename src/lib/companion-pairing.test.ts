import { describe, expect, it } from "vitest";
import { phonePairingLink } from "../../shared/pairing-link";
import {
  companionPairingAddressText,
  companionPairingRoute,
  companionPairingRoutePin,
  companionPairingRoutePinAvailable,
} from "./companion-pairing";

describe("companionPairingRoute", () => {
  const token = `omb_pair_${"a".repeat(43)}`;

  const decodedEndpoints = (link: string) => {
    const encoded = new URL(link).searchParams.get("endpoints");
    if (!encoded) return null;
    const padded = encoded.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  };

  it("makes the automatic QR hosted-only even when 节点小宝 and LAN are advertised", () => {
    const endpoints = [
      { url: "https://device.lantera.com", kind: "hosted" as const, priority: 0 },
      { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      { url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 },
    ];
    const route = companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      lan: "192.168.1.42",
      hosts: ["10.20.30.2", "192.168.1.42"],
      endpoints,
    }, "automatic");

    expect(route).toEqual({
      address: "device.lantera.com",
      port: 443,
      hosts: ["device.lantera.com"],
      endpoints: [endpoints[0]],
    });
    const link = phonePairingLink({ ...route!, code: "004209", token });
    const url = new URL(link!);
    expect(url.searchParams.get("address")).toBe("device.lantera.com:443");
    expect(url.searchParams.get("hosts")).toBe("device.lantera.com");
    expect(url.searchParams.get("hosts")).not.toContain("192.168.1.42");
    expect(url.searchParams.get("hosts")).not.toContain("10.20.30.2");
    expect(decodedEndpoints(link!)).toEqual([endpoints[0]]);
    expect(companionPairingRoutePin({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      lan: "192.168.1.42",
      hosts: ["10.20.30.2", "192.168.1.42"],
      endpoints,
    }, "automatic")?.protectedEndpoint?.kind).toBe("hosted");
  });

  it("refuses automatic pairing when hosted HTTPS is not ready", () => {
    const source = {
      port: 8810,
      jdxbAddress: "10.20.30.2",
      lan: "192.168.1.42",
      hosts: ["10.20.30.2", "192.168.1.42", "lantera-aa.local"],
      endpoints: [
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 0 },
        { url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 100 },
      ],
    };

    expect(companionPairingRoute(source, "automatic")).toBeNull();
    expect(companionPairingRoutePin(source, "automatic")).toBeNull();
  });

  it("pins the protected automatic transport instead of downgrading the live QR to LAN", () => {
    const opened = {
      port: 8810,
      lan: "192.168.1.42",
      hosts: ["192.168.1.42"],
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted" as const, priority: 0 },
        { url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 },
      ],
    };
    const pin = companionPairingRoutePin(opened, "automatic");
    expect(pin?.protectedEndpoint).toEqual({
      url: "https://device.lantera.com",
      kind: "hosted",
      priority: 0,
    });
    expect(pin?.route).toMatchObject({
      address: "device.lantera.com",
      port: 443,
      hosts: ["device.lantera.com"],
    });

    const withdrawn = {
      ...opened,
      endpoints: [{ url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 }],
    };
    expect(companionPairingRoute(withdrawn, "automatic")).toBeNull();
    expect(companionPairingRoutePinAvailable(withdrawn, pin!)).toBe(false);
    expect(pin?.route.endpoints?.map((endpoint) => endpoint.kind)).toEqual(["hosted"]);
  });

  it("does not substitute a different protected transport for the pinned one", () => {
    const opened = {
      port: 8810,
      jdxbAddress: "10.20.30.2",
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted" as const, priority: 0 },
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      ],
    };
    const pin = companionPairingRoutePin(opened, "automatic");
    expect(pin?.protectedEndpoint?.kind).toBe("hosted");
    expect(companionPairingRoutePinAvailable({
      endpoints: [opened.endpoints[1]],
    }, pin!)).toBe(false);
  });

  it("selects hosted HTTPS regardless of an unprotected endpoint's priority", () => {
    expect(companionPairingRoutePin({
      port: 8810,
      lan: "192.168.1.42",
      endpoints: [
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 0 },
        { url: "https://device.lantera.com", kind: "hosted", priority: 100 },
      ],
    }, "automatic")?.route).toEqual({
      address: "device.lantera.com",
      port: 443,
      hosts: ["device.lantera.com"],
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 100 },
      ],
    });
  });

  it("makes the explicitly selected LAN route first without losing protected upgrades", () => {
    const route = companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      lan: "192.168.1.42",
      hosts: ["10.20.30.2", "192.168.1.42", "lantera-aa.local"],
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 0 },
        { url: "http://10.20.30.2:8810", kind: "jdxb", priority: 100 },
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 200 },
        { url: "http://lantera-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local");

    expect(route?.address).toBe("192.168.1.42");
    expect(route?.port).toBe(8810);
    expect(route?.hosts).toEqual([
      "192.168.1.42",
      "lantera-aa.local",
    ]);
    const link = phonePairingLink({ ...route!, code: "004209", token });
    expect(new URL(link!).searchParams.get("address")).toBe("192.168.1.42:8810");
    expect(decodedEndpoints(link!)).toEqual([
      { url: "http://192.168.1.42:8810", kind: "lan", priority: 0 },
      { url: "https://device.lantera.com", kind: "hosted", priority: 100 },
      { url: "http://lantera-aa.local:8810", kind: "bonjour", priority: 200 },
    ]);
  });

  it("keeps an explicitly selected 节点小宝 route off cleartext LAN fallbacks", () => {
    const route = companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      lan: "192.168.1.42",
      hosts: ["10.20.30.2", "192.168.1.42", "lantera-aa.local"],
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 0 },
        { url: "http://10.20.30.2:8810", kind: "jdxb", priority: 100 },
        { url: "http://192.168.1.42:8810", kind: "lan", priority: 200 },
        { url: "http://lantera-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "jdxb");

    expect(route).toMatchObject({
      address: "10.20.30.2",
      port: 8810,
      hosts: ["10.20.30.2"],
    });
    const link = phonePairingLink({ ...route!, code: "004209", token });
    expect(decodedEndpoints(link!)).toEqual([
      { url: "http://10.20.30.2:8810", kind: "jdxb", priority: 0 },
      { url: "https://device.lantera.com", kind: "hosted", priority: 100 },
    ]);
    expect(new URL(link!).searchParams.get("hosts")).toBe("10.20.30.2");
  });

  it("accepts a 节点小宝 HTTPS tunnel domain on port 443", () => {
    const route = companionPairingRoute({
      port: 8810,
      routes: { jdxb: { on: true, address: "https://my-mac.iepose.cn" } },
      endpoints: [],
    }, "jdxb");

    expect(route).toEqual({
      address: "my-mac.iepose.cn",
      port: 443,
      hosts: ["my-mac.iepose.cn"],
      endpoints: [{ url: "https://my-mac.iepose.cn", kind: "jdxb", priority: 0 }],
    });
  });

  it("refuses a cleartext 节点小宝 hostname that is not a private IP", () => {
    expect(companionPairingRoute({
      port: 8810,
      jdxbAddress: "attacker.example",
      endpoints: [
        { url: "http://attacker.example:8810", kind: "jdxb", priority: 0 },
      ],
    }, "jdxb")).toBeNull();
  });

  it("uses the enabled 节点小宝 route address when the sidecar reports no jdxb endpoint or jdxbAddress", () => {
    const source = {
      port: 8810,
      routes: { jdxb: { on: true, address: "10.20.30.2" } },
      lan: "192.168.1.42",
      endpoints: [
        { url: "http://192.168.1.42:8810", kind: "lan" as const, priority: 200 },
      ],
    };
    const route = companionPairingRoute(source, "jdxb");
    expect(route?.address).toBe("10.20.30.2");
    expect(route?.port).toBe(8810);
    expect(route?.hosts).toEqual(["10.20.30.2"]);
    const pin = companionPairingRoutePin(source, "jdxb");
    expect(pin?.protectedEndpoint).toEqual({
      url: "http://10.20.30.2:8810",
      kind: "jdxb",
      priority: 0,
    });
    expect(companionPairingRoutePinAvailable(source, pin!)).toBe(true);
  });

  it("prefers the saved 节点小宝 route address over a stale advertised endpoint", () => {
    const source = {
      port: 8810,
      jdxbAddress: "10.20.30.2",
      routes: { jdxb: { on: true, address: "10.20.30.9" } },
      endpoints: [
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      ],
    };
    const route = companionPairingRoute(source, "jdxb");
    expect(route?.address).toBe("10.20.30.9");
    const pin = companionPairingRoutePin(source, "jdxb");
    expect(pin?.protectedEndpoint).toEqual({
      url: "http://10.20.30.9:8810",
      kind: "jdxb",
      priority: 0,
    });
    expect(companionPairingRoutePinAvailable(source, pin!)).toBe(true);
  });

  it("falls back to an advertised 节点小宝 endpoint when the saved address is rejected", () => {
    const source = {
      port: 8810,
      routes: { jdxb: { on: true, address: "attacker.example" } },
      endpoints: [
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      ],
    };
    expect(companionPairingRoute(source, "jdxb")?.address).toBe("10.20.30.2");
  });

  it("ignores a 节点小宝 route address that is switched off", () => {
    expect(companionPairingRoute({
      port: 8810,
      routes: { jdxb: { on: false, address: "10.20.30.2" } },
      endpoints: [],
    }, "jdxb")).toBeNull();
  });

  it("refuses an advertised 节点小宝 endpoint when the switch is off", () => {
    expect(companionPairingRoute({
      port: 8810,
      routes: { jdxb: { on: false, address: "10.20.30.2" } },
      endpoints: [
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      ],
    }, "jdxb")).toBeNull();
  });

  it("refuses a jdxbAddress when the switch is off", () => {
    expect(companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      routes: { jdxb: { on: false, address: "10.20.30.2" } },
      endpoints: [],
    }, "jdxb")).toBeNull();
  });

  it("ignores a cleartext public hostname from the enabled 节点小宝 route", () => {
    expect(companionPairingRoute({
      port: 8810,
      routes: { jdxb: { on: true, address: "attacker.example" } },
      endpoints: [],
    }, "jdxb")).toBeNull();
  });

  it("does not keep a 节点小宝 pin when the enabled route address changes", () => {
    const source = {
      port: 8810,
      routes: { jdxb: { on: true, address: "10.20.30.2" } },
      endpoints: [],
    };
    const pin = companionPairingRoutePin(source, "jdxb");
    expect(pin).not.toBeNull();
    expect(companionPairingRoutePinAvailable({
      ...source,
      routes: { jdxb: { on: true, address: "10.20.30.9" } },
    }, pin!)).toBe(false);
    expect(companionPairingRoutePinAvailable({
      ...source,
      routes: { jdxb: { on: false, address: "10.20.30.2" } },
    }, pin!)).toBe(false);
    const staleEndpoint = {
      url: "http://10.20.30.2:8810",
      kind: "jdxb" as const,
      priority: 100,
    };
    expect(companionPairingRoutePinAvailable({
      ...source,
      routes: { jdxb: { on: true, address: "10.20.30.9" } },
      endpoints: [staleEndpoint],
    }, pin!)).toBe(false);
    expect(companionPairingRoutePinAvailable({
      ...source,
      routes: { jdxb: { on: false, address: "10.20.30.2" } },
      endpoints: [staleEndpoint],
    }, pin!)).toBe(false);
  });

  it("does not keep an advertised 节点小宝 pin when its endpoint is withdrawn", () => {
    const source = {
      port: 8810,
      routes: { jdxb: { on: true, address: "10.20.30.2" } },
      endpoints: [
        { url: "http://10.20.30.2:8810", kind: "jdxb" as const, priority: 100 },
      ],
    };
    const pin = companionPairingRoutePin(source, "jdxb");
    expect(pin?.protectedEndpointAdvertised).toBe(true);
    expect(companionPairingRoutePinAvailable(source, pin!)).toBe(true);
    expect(companionPairingRoutePinAvailable({ ...source, endpoints: [] }, pin!)).toBe(false);
  });

  it("keeps a 节点小宝 pin built from jdxbAddress when routes and endpoints are absent", () => {
    const source = { port: 8810, jdxbAddress: "10.20.30.2" };
    const pin = companionPairingRoutePin(source, "jdxb");
    expect(pin).not.toBeNull();
    expect(pin?.protectedEndpointAdvertised).toBe(false);
    expect(companionPairingRoutePinAvailable(source, pin!)).toBe(true);
    expect(companionPairingRoutePinAvailable({ ...source, jdxbAddress: "10.20.30.9" }, pin!)).toBe(false);
  });

  it("refuses explicit local pairing when no LAN or Bonjour route exists", () => {
    expect(companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      hosts: ["10.20.30.2"],
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 0 },
        { url: "http://10.20.30.2:8810", kind: "jdxb", priority: 100 },
      ],
    }, "local")).toBeNull();
  });

  it("uses an advertised Bonjour route when no LAN address is available", () => {
    const route = companionPairingRoute({
      port: 8810,
      hosts: ["10.20.30.2", "lantera-aa.local"],
      discovery: { advertising: true, name: "lantera-aa.local" },
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 0 },
        { url: "http://lantera-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local");

    expect(route?.address).toBe("lantera-aa.local");
    expect(route?.hosts?.[0]).toBe("lantera-aa.local");
    expect(route?.endpoints?.map((endpoint) => endpoint.kind)).toEqual(["bonjour", "hosted"]);
  });

  it("does not treat an inactive synthetic Bonjour name as a reachable local route", () => {
    expect(companionPairingRoute({
      port: 8810,
      hosts: ["10.20.30.2", "lantera-aa.local"],
      discovery: { advertising: false, name: "lantera-aa.local" },
      endpoints: [
        { url: "https://device.lantera.com", kind: "hosted", priority: 0 },
        { url: "http://lantera-aa.local:8810", kind: "bonjour", priority: 300 },
      ],
    }, "local")).toBeNull();
  });
});

describe("companionPairingAddressText", () => {
  it("writes a hosted or 节点小宝 HTTPS route with its scheme, so a phone does not send the code as HTTP to port 443", () => {
    const hosted = { url: "https://device.lantera.com", kind: "hosted" as const, priority: 0 };
    const route = companionPairingRoute({ port: 8810, endpoints: [hosted] }, "automatic");
    expect(companionPairingAddressText(route!)).toBe("https://device.lantera.com");

    const jdxbHttps = companionPairingRoute({
      port: 8810,
      routes: { jdxb: { on: true, address: "https://my-mac.iepose.cn" } },
    }, "jdxb");
    expect(companionPairingAddressText(jdxbHttps!)).toBe("https://my-mac.iepose.cn");
  });

  it("keeps a hosted route's non-default port", () => {
    expect(companionPairingAddressText({
      address: "box.example.com",
      port: 8443,
      endpoints: [{ url: "https://box.example.com:8443", kind: "hosted", priority: 0 }],
    })).toBe("https://box.example.com:8443");
  });

  it("leaves direct routes as host:port", () => {
    const route = companionPairingRoute({
      port: 8810,
      jdxbAddress: "10.20.30.2",
      endpoints: [{ url: "http://10.20.30.2:8810", kind: "jdxb", priority: 100 }],
    }, "jdxb");

    expect(companionPairingAddressText(route!)).toBe("10.20.30.2:8810");
    expect(companionPairingAddressText({ address: "192.168.1.42", port: 8810 })).toBe("192.168.1.42:8810");
  });
});
