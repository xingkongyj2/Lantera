export declare const JDXB_DOWNLOAD_URL: string;
export declare const JDXB_PC_DOWNLOAD_URL: string;

export interface JdxbInterfaceAddresses {
  explicit: string[];
  tunnel: string[];
  lan: string[];
}

export type ParsedJdxbAddress =
  | { kind: "ip"; host: string; address: string; https: false }
  | { kind: "https"; host: string; origin: string; address: string; https: true };

export declare function bareAddress(address: unknown): string;
export declare function isFakeIpRange(address: unknown): boolean;
export declare function inPrivateNetworkRange(address: unknown): boolean;
export declare function isJdxbInterfaceName(name: unknown): boolean;
export declare function isTunnelInterfaceName(name: unknown): boolean;
export declare function isExcludedVirtualInterface(name: unknown): boolean;
export declare function isJdxbTunnelHost(host: unknown): boolean;
export declare function jdxbInterfaceAddresses(
  interfaces?: NodeJS.Dict<Array<{ address?: string; internal?: boolean; family?: string | number }>>,
): JdxbInterfaceAddresses;
export declare function privateNetworkAddresses(
  interfaces?: NodeJS.Dict<Array<{ address?: string; internal?: boolean; family?: string | number }>>,
): string[];
export declare function allLocalPrivateAddresses(
  interfaces?: NodeJS.Dict<Array<{ address?: string; internal?: boolean; family?: string | number }>>,
): string[];
export declare function onPrivateNetwork(
  interfaces?: NodeJS.Dict<Array<{ address?: string; internal?: boolean; family?: string | number }>>,
): boolean;
export declare function parseJdxbAddress(input: unknown): ParsedJdxbAddress | null;
export declare function isValidJdxbAddress(input: unknown): boolean;
export declare function privateNetOrigin(address: unknown, port?: number): string | null;
export declare function privateNetDisplayName(address: unknown): string | null;
export declare function privateNetHosts(options: { name?: string | null; addresses?: readonly string[]; port?: number }): Set<string>;
