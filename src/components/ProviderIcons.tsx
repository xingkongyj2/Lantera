import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";
import type { InstanceInfo } from "@/state/store";
import type { ProviderIconPreset } from "../../shared/provider-icon";
import { FADED_PROVIDER_MARK, providerMarkTone } from "./provider-mark-fade";

export interface IconProps {
  size?: number;
  className?: string;
}

export function CodexMark({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 260" preserveAspectRatio="xMidYMid" className={cn("fill-[var(--color-ink)]", className)}>
      <path d="M239.184 106.203a64.716 64.716 0 0 0-5.576-53.103C219.452 28.459 191 15.784 163.213 21.74A65.586 65.586 0 0 0 52.096 45.22a64.716 64.716 0 0 0-43.23 31.36c-14.31 24.602-11.061 55.634 8.033 76.74a64.665 64.665 0 0 0 5.525 53.102c14.174 24.65 42.644 37.324 70.446 31.36a64.72 64.72 0 0 0 48.754 21.744c28.481.025 53.714-18.361 62.414-45.481a64.767 64.767 0 0 0 43.229-31.36c14.137-24.558 10.875-55.423-8.083-76.483Zm-97.56 136.338a48.397 48.397 0 0 1-31.105-11.255l1.535-.87 51.67-29.825a8.595 8.595 0 0 0 4.247-7.367v-72.85l21.845 12.636c.218.111.37.32.409.563v60.367c-.056 26.818-21.783 48.545-48.601 48.601Zm-104.466-44.61a48.345 48.345 0 0 1-5.781-32.589l1.534.921 51.722 29.826a8.339 8.339 0 0 0 8.441 0l63.181-36.425v25.221a.87.87 0 0 1-.358.665l-52.335 30.184c-23.257 13.398-52.97 5.431-66.404-17.803ZM23.549 85.38a48.499 48.499 0 0 1 25.58-21.333v61.39a8.288 8.288 0 0 0 4.195 7.316l62.874 36.272-21.845 12.636a.819.819 0 0 1-.767 0L41.353 151.53c-23.211-13.454-31.171-43.144-17.804-66.405v.256Zm179.466 41.695-63.08-36.63L161.73 77.86a.819.819 0 0 1 .768 0l52.233 30.184a48.6 48.6 0 0 1-7.316 87.635v-61.391a8.544 8.544 0 0 0-4.4-7.213Zm21.742-32.69-1.535-.922-51.619-30.081a8.39 8.39 0 0 0-8.492 0L99.98 99.808V74.587a.716.716 0 0 1 .307-.665l52.233-30.133a48.652 48.652 0 0 1 72.236 50.391v.205ZM88.061 139.097l-21.845-12.585a.87.87 0 0 1-.41-.614V65.685a48.652 48.652 0 0 1 79.757-37.346l-1.535.87-51.67 29.825a8.595 8.595 0 0 0-4.246 7.367l-.051 72.697Zm11.868-25.58 28.138-16.217 28.188 16.218v32.434l-28.086 16.218-28.188-16.218-.052-32.434Z" />
    </svg>
  );
}

export function KimiMark({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn("fill-[var(--color-ink)]", className)} aria-hidden>
      <path
        d="M21.846 0a1.923 1.923 0 110 3.846H20.15a.226.226 0 01-.227-.226V1.923C19.923.861 20.784 0 21.846 0z"
        fill="#1783FF"
      />
      <path
        d="M11.065 11.199l7.257-7.2c.137-.136.06-.41-.116-.41H14.3a.164.164 0 00-.117.051l-7.82 7.756c-.122.12-.302.013-.302-.179V3.82c0-.127-.083-.23-.185-.23H3.186c-.103 0-.186.103-.186.23V19.77c0 .128.083.23.186.23h2.69c.103 0 .186-.102.186-.23v-3.25c0-.069.025-.135.069-.178l2.424-2.406a.158.158 0 01.205-.023l6.484 4.772a7.677 7.677 0 003.453 1.283c.108.012.2-.095.2-.23v-3.06c0-.117-.07-.212-.164-.227a5.028 5.028 0 01-2.027-.807l-5.613-4.064c-.117-.078-.132-.279-.028-.381z"
        fill="var(--color-ink)"
      />
    </svg>
  );
}

export function AntigravityMark({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn("fill-[var(--color-ink)]", className)} aria-hidden>
      <path
        fillRule="evenodd"
        d="M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"
      />
    </svg>
  );
}

export function QwenMark({ size = 16, className }: IconProps) {
  const grad = "omb-qwen-mark";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill={`url(#${grad})`}
        fillRule="nonzero"
        d="M12.604 1.34c.393.69.784 1.382 1.174 2.075a.18.18 0 00.157.091h5.552c.174 0 .322.11.446.327l1.454 2.57c.19.337.24.478.024.837-.26.43-.513.864-.76 1.3l-.367.658c-.106.196-.223.28-.04.512l2.652 4.637c.172.301.111.494-.043.77-.437.785-.882 1.564-1.335 2.34-.159.272-.352.375-.68.37-.777-.016-1.552-.01-2.327.016a.099.099 0 00-.081.05 575.097 575.097 0 01-2.705 4.74c-.169.293-.38.363-.725.364-.997.003-2.002.004-3.017.002a.537.537 0 01-.465-.271l-1.335-2.323a.09.09 0 00-.083-.049H4.982c-.285.03-.553-.001-.805-.092l-1.603-2.77a.543.543 0 01-.002-.54l1.207-2.12a.198.198 0 000-.197 550.951 550.951 0 01-1.875-3.272l-.79-1.395c-.16-.31-.173-.496.095-.965.465-.813.927-1.625 1.387-2.436.132-.234.304-.334.584-.335a338.3 338.3 0 012.589-.001.124.124 0 00.107-.063l2.806-4.895a.488.488 0 01.422-.246c.524-.001 1.053 0 1.583-.006L11.704 1c.341-.003.724.032.9.34zm-3.432.403a.06.06 0 00-.052.03L6.254 6.788a.157.157 0 01-.135.078H3.253c-.056 0-.07.025-.041.074l5.81 10.156c.025.042.013.062-.034.063l-2.795.015a.218.218 0 00-.2.116l-1.32 2.31c-.044.078-.021.118.068.118l5.716.008c.046 0 .08.02.104.061l1.403 2.454c.046.081.092.082.139 0l5.006-8.76.783-1.382a.055.055 0 01.096 0l1.424 2.53a.122.122 0 00.107.062l2.763-.02a.04.04 0 00.035-.02.041.041 0 000-.04l-2.9-5.086a.108.108 0 010-.113l.293-.507 1.12-1.977c.024-.041.012-.062-.035-.062H9.2c-.059 0-.073-.026-.043-.077l1.434-2.505a.107.107 0 000-.114L9.225 1.774a.06.06 0 00-.053-.031zm6.29 8.02c.046 0 .058.02.034.06l-.832 1.465-2.613 4.585a.056.056 0 01-.05.029.058.058 0 01-.05-.029L8.498 9.841c-.02-.034-.01-.052.028-.054l.216-.012 6.722-.012z"
      />
      <defs>
        <linearGradient id={grad} x1="0%" x2="100%" y1="0%" y2="0%">
          <stop offset="0%" stopColor="#6336E7" stopOpacity={0.92} />
          <stop offset="100%" stopColor="#6F69F7" stopOpacity={0.92} />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function DeepSeekMark({ size = 16, className }: IconProps) {
  // DeepSeek whale, path from Simple Icons (CC0 1.0), brand blue.
  return <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true"><path fill="#5786FE" d="M23.748 4.651c-.254-.124-.364.113-.512.233-.423.437-.857.794-1.51.763-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.789-.347-1.077-.626-1.26-1.424-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323l-.266.833c-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-1.06-1.024-1.97-2.183-3.286-2.93-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-1.27.006-2.312.621-3.152.821a9.6 9.6 0 0 0-2.883-.101c-3.75.419-5.994 3.589-5.757 7.395.218 3.496 2.247 6.521 5.258 8.037 2.52 1.269 5.649 1.474 8.484-.924.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 2.056-2.431 3.44-5.604 3.392-7.847-.004-.171.035-.238.23-.257 2.371-.246 3.642-1.764 3.838-3.992.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-2.919-1.718-4.443-4.959-4.6-7.788-.02-.385.094-.522.477-.592 2.602-.471 5.025.581 6.997 2.736 1.652 1.807 2.631 4.049 4.682 5.785.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 1 1 .614.001.306.306 0 0 1-.614 0m3.11 1.596c-.494.199-.931.222-1.389-.094-.274-.23-.47-.358-.551-.758-.122-.602.111-.903-.223-1.315-.188-.156-.426-.199-.689-.199-.454 0-.553-.298-.368-.636.356-.422.859-.442 1.338-.29.72.294 1.319 1.129 1.706 1.743.176.264.336.536.446.848.066.194-.02.353-.25.45" /></svg>;
}

export function CustomApiMark({ size = 16, className }: IconProps) {
  return <SlidersHorizontal size={size} className={cn("text-ink-secondary", className)} aria-hidden="true" />;
}

export function ProviderMark({ driverKind, size, className }: IconProps & { driverKind: string }) {
  switch (driverKind) {
    case "codex":
      return <CodexMark size={size} className={className} />;
    case "kimiAgent":
      return <KimiMark size={size} className={className} />;
    case "antigravityAgent":
      return <AntigravityMark size={size} className={className} />;
    case "qwenAgent":
      return <QwenMark size={size} className={className} />;
    case "deepseek":
      return <DeepSeekMark size={size} className={className} />;
    case "qwenApi":
      return <QwenMark size={size} className={className} />;
    case "openai-compat":
    case "openaiCompat":
      return <CustomApiMark size={size} className={className} />;
    default:
      return (
        <span className={cn("flex size-full items-center justify-center text-[10px] font-semibold tracking-tight text-ink-secondary", className)}>
          {(driverKind.replace(/Agent$/i, "").slice(0, 1) || "?").toUpperCase()}
        </span>
      );
  }
}

/** Built-in provider identities for an instance override.
 * Paths for Gemini and DeepSeek are from Simple Icons (CC0 1.0). */
export function PresetProviderMark({ preset, size = 16, className }: IconProps & { preset: ProviderIconPreset }) {
  switch (preset) {
    case "openai": return <CodexMark size={size} className={className} />;
    case "qwen": return <QwenMark size={size} className={className} />;
    case "moonshot": return <KimiMark size={size} className={className} />;
    case "google":
      return <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path fill="#8E75B2" d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81" />
      </svg>;
    case "deepseek":
      return <DeepSeekMark size={size} className={className} />;
    case "custom":
      return <CustomApiMark size={size} className={className} />;
  }
}

export function InstanceProviderMark({ instance, size = 16, className, subtle = false }: IconProps & {
  instance: Pick<InstanceInfo, "driverKind" | "icon">;
  subtle?: boolean;
}) {
  if (subtle) {
    const tone = providerMarkTone(instance);
    return (
      <span data-provider-mark={tone} className={cn("inline-flex shrink-0 transition-opacity", FADED_PROVIDER_MARK[tone], className)} style={{ width: size, height: size }}>
        <InstanceProviderMark instance={instance} size={size} />
      </span>
    );
  }
  if (instance.icon?.kind === "custom") {
    return <CustomProviderMark key={instance.icon.dataUrl} dataUrl={instance.icon.dataUrl} driverKind={instance.driverKind} size={size} className={className} />;
  }
  if (instance.icon?.kind === "preset") {
    return <PresetProviderMark preset={instance.icon.preset} size={size} className={className} />;
  }
  return <ProviderMark driverKind={instance.driverKind} size={size} className={className} />;
}

function CustomProviderMark({ dataUrl, driverKind, size = 16, className }: IconProps & { dataUrl: string; driverKind: string }) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <ProviderMark driverKind={driverKind} size={size} className={className} />
    : <img src={dataUrl} alt="" width={size} height={size} onError={() => setFailed(true)}
        className={cn("rounded-[22%] object-cover", className)} />;
}
