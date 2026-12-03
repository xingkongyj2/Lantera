export type CloudSandboxProvider = "aliyun" | "ppio" | "custom";

export const CLOUD_SANDBOX_PROVIDERS = ["aliyun", "ppio", "custom"] as const;
export const DEFAULT_CLOUD_SANDBOX_PROVIDER: CloudSandboxProvider = "aliyun";

export const ALIYUN_SANDBOX_REGIONS = [
  "cn-beijing",
  "cn-shanghai",
  "cn-hangzhou",
  "cn-shenzhen",
  "cn-hongkong",
  "ap-southeast-1",
] as const;
export type AliyunSandboxRegion = (typeof ALIYUN_SANDBOX_REGIONS)[number];

export const DEFAULT_ALIYUN_SANDBOX_REGION: AliyunSandboxRegion = "cn-beijing";
export const DEFAULT_ALIYUN_DESKTOP_TEMPLATE = "lantera-desktop";
export const DEFAULT_ALIYUN_DESKTOP_IMAGE_TAG = "v0.0.44";
export const DEFAULT_PPIO_DOMAIN = "sandbox.ppio.cn";
export const DEFAULT_CUSTOM_E2B_DOMAIN = "e2b.dev";
export const DEFAULT_E2B_DESKTOP_TEMPLATE = "desktop";

export const CLOUD_SANDBOX_CONSOLE_URLS: Record<CloudSandboxProvider, string> = {
  aliyun: "https://console.aliyun.com/sandbox",
  ppio: "https://ppio.com/settings/key-management",
  custom: "https://e2b.dev/dashboard",
};

export function cloudSandboxConsoleUrl(provider: CloudSandboxProvider, region?: string): string {
  if (provider === "aliyun") {
    return `https://console.aliyun.com/sandbox/${normalizeAliyunRegion(region)}/sandbox-instances`;
  }
  return CLOUD_SANDBOX_CONSOLE_URLS[provider];
}

export interface CloudSandboxConfigInput {
  provider?: CloudSandboxProvider | string;
  region?: string;
  domain?: string;
  template?: string;
}

export interface ResolvedCloudSandboxEndpoint {
  provider: CloudSandboxProvider;
  region: string;
  domain: string;
  apiUrl: string;
  template: string;
  explicitTemplate: boolean;
  desktopImage: string;
}

export function normalizeCloudSandboxProvider(raw?: string): CloudSandboxProvider {
  const value = raw?.trim().toLowerCase();
  if (value === "aliyun" || value === "ppio" || value === "custom") return value;
  return DEFAULT_CLOUD_SANDBOX_PROVIDER;
}

export function normalizeAliyunRegion(raw?: string): string {
  const cleaned = raw?.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return cleaned || DEFAULT_ALIYUN_SANDBOX_REGION;
}

export function normalizeSandboxDomain(raw?: string): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^api\./i, "")
    .replace(/\/.*$/, "");
  return cleaned;
}

export function aliyunDesktopImageForRegion(region: string, env: Record<string, string | undefined> = {}): string {
  const explicit = env.E2B_DESKTOP_IMAGE?.trim();
  if (explicit) return explicit;
  return `fc-e2b-registry.${normalizeAliyunRegion(region)}.cr.aliyuncs.com/runtime/desktop:${DEFAULT_ALIYUN_DESKTOP_IMAGE_TAG}`;
}

export function resolveCloudSandboxEndpoint(
  config: CloudSandboxConfigInput = {},
  env: Record<string, string | undefined> = {},
): ResolvedCloudSandboxEndpoint {
  const envProvider = env.E2B_PROVIDER?.trim();
  const envDomain = normalizeSandboxDomain(env.E2B_DOMAIN);
  const inferredProvider: CloudSandboxProvider = config.provider
    ? normalizeCloudSandboxProvider(config.provider)
    : envProvider
      ? normalizeCloudSandboxProvider(envProvider)
      : envDomain === DEFAULT_PPIO_DOMAIN
        ? "ppio"
        : envDomain && !envDomain.endsWith(".sandbox.aliyuncs.com") && !envDomain.endsWith(".e2b.fc.aliyuncs.com")
          ? "custom"
          : DEFAULT_CLOUD_SANDBOX_PROVIDER;

  const region = normalizeAliyunRegion(config.region || env.E2B_REGION_ID);
  const customDomain = normalizeSandboxDomain(config.domain) || envDomain || DEFAULT_CUSTOM_E2B_DOMAIN;
  const domain = inferredProvider === "aliyun"
    ? `${region}.sandbox.aliyuncs.com`
    : inferredProvider === "ppio"
      ? DEFAULT_PPIO_DOMAIN
      : customDomain;

  const explicitApiUrl = env.E2B_API_URL?.trim() || env.OMB_BOAT_API?.trim();
  const apiUrl = explicitApiUrl
    ? (/^https?:\/\//i.test(explicitApiUrl) ? explicitApiUrl : `https://${explicitApiUrl}`).replace(/\/+$/, "")
    : `https://api.${domain}`;

  const explicitTemplateValue = config.template?.trim() || env.E2B_DESKTOP_TEMPLATE?.trim() || "";
  const template = explicitTemplateValue
    || (inferredProvider === "aliyun" ? DEFAULT_ALIYUN_DESKTOP_TEMPLATE : DEFAULT_E2B_DESKTOP_TEMPLATE);

  return {
    provider: inferredProvider,
    region,
    domain,
    apiUrl,
    template,
    explicitTemplate: Boolean(explicitTemplateValue),
    desktopImage: aliyunDesktopImageForRegion(region, env),
  };
}
