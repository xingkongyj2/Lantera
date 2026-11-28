/**
 * 运行状态专用小团子（墨墨）IP 徽章：成功 / 失败 / 有提示 / 运行中 / 空闲。
 */

export type RunTuanziMood = "success" | "failed" | "warning" | "running" | "idle";

const PALETTE: Record<RunTuanziMood, { bg: string; border: string; badge: string }> = {
  success: { bg: "#EFFAF4", border: "#CBEAD7", badge: "#22B573" },
  failed: { bg: "#FEF3F3", border: "#F6CDCD", badge: "#EF4444" },
  warning: { bg: "#FFF9EC", border: "#F2DCAD", badge: "#F2A21B" },
  running: { bg: "#F2F7FF", border: "#D0E2FF", badge: "#2F7BFF" },
  idle: { bg: "#F5F4F2", border: "#E4E2DC", badge: "#A8A49E" },
};

function resolveMood(status: string): RunTuanziMood {
  if (["success", "pass", "repaired", "completed", "done"].includes(status)) return "success";
  if (["failed", "fail", "error", "escalated"].includes(status)) return "failed";
  if (["warning", "warn", "incomplete", "interrupted"].includes(status)) return "warning";
  if (["running", "active", "working"].includes(status)) return "running";
  return "idle";
}

export function RunStatusTuanzi({ status, size = 36 }: { status: string; size?: number }) {
  const mood = resolveMood(status);
  const theme = PALETTE[mood];

  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" className="shrink-0 select-none" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="38" height="38" rx="11" fill={theme.bg} stroke={theme.border} strokeWidth="1.2" />
      <g className={mood === "running" ? "tuanzi-run-bob" : undefined}>
        <g transform={mood === "failed" ? "rotate(22 19 13.5)" : undefined}>
          <path d="M19 13.6 C19 11.2 19.6 9.3 20.6 7.8" stroke={mood === "failed" ? "#7E9187" : "#159A5D"} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M20.4 8.6 C22.8 5.9 27.1 6.6 26.5 9.3 C24.2 11.2 21.6 10.6 20.4 8.6 Z" fill={mood === "failed" ? "#9CB0A5" : "#22B573"} />
          <path d="M19.5 10 C17.6 7.7 14 8.3 14.3 10.2 C16 11.8 18.2 11.5 19.5 10 Z" fill={mood === "failed" ? "#BAC9C1" : "#5FD39A"} />
        </g>
        <ellipse cx="7.4" cy="24.6" rx="1.9" ry="2.8" fill={mood === "idle" ? "#2C2C31" : "#141417"} transform="rotate(-18 7.4 24.6)" />
        <ellipse cx="30.6" cy="24.6" rx="1.9" ry="2.8" fill={mood === "idle" ? "#2C2C31" : "#141417"} transform="rotate(18 30.6 24.6)" />
        <path d="M19 13 C26.2 13 30.2 17.6 30.2 23.2 C30.2 28.6 26 31.8 19 31.8 C12 31.8 7.8 28.6 7.8 23.2 C7.8 17.6 11.8 13 19 13 Z" fill={mood === "idle" ? "#2C2C31" : "#141417"} />

        {mood === "success" && (
          <>
            <path d="M13.2 22.3 Q15.2 19.8 17.2 22.3" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
            <path d="M20.8 22.3 Q22.8 19.8 24.8 22.3" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
            <ellipse cx="12.2" cy="24.7" rx="1.7" ry="1.05" fill="#FF8DA6" opacity="0.58" />
            <ellipse cx="25.8" cy="24.7" rx="1.7" ry="1.05" fill="#FF8DA6" opacity="0.58" />
            <path d="M17.2 25.4 Q19 27.1 20.8 25.4" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.92" />
          </>
        )}
        {mood === "failed" && (
          <>
            <path d="M13.6 20.4 L16.6 23.4 M16.6 20.4 L13.6 23.4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M21.4 20.4 L24.4 23.4 M24.4 20.4 L21.4 23.4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M17 26.8 Q19 25 21 26.8" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.88" />
            <path d="M29.4 14.4 C29.4 14.4 31.3 16.7 31.3 17.9 A1.9 1.9 0 0 1 27.5 17.9 C27.5 16.7 29.4 14.4 29.4 14.4 Z" fill="#63B6FF" />
          </>
        )}
        {mood === "warning" && (
          <>
            <circle cx="15.3" cy="21.7" r="2.45" fill="#FFFFFF" />
            <circle cx="22.7" cy="21.7" r="2.45" fill="#FFFFFF" />
            <circle cx="15.3" cy="21.7" r="1.2" fill="#141417" />
            <circle cx="22.7" cy="21.7" r="1.2" fill="#141417" />
            <circle cx="19" cy="26.1" r="1.2" stroke="#FFFFFF" strokeWidth="1.4" opacity="0.9" />
          </>
        )}
        {mood === "running" && (
          <>
            <ellipse cx="15.3" cy="21.7" rx="2.2" ry="2.65" fill="#FFFFFF" />
            <ellipse cx="22.7" cy="21.7" rx="2.2" ry="2.65" fill="#FFFFFF" />
            <circle cx="15.9" cy="21.2" r="1.15" fill="#141417" />
            <circle cx="23.3" cy="21.2" r="1.15" fill="#141417" />
            <circle cx="16.3" cy="20.6" r="0.45" fill="#FFFFFF" />
            <circle cx="23.7" cy="20.6" r="0.45" fill="#FFFFFF" />
            <path d="M17.5 25.6 Q19 26.8 20.5 25.6" stroke="#FFFFFF" strokeWidth="1.45" strokeLinecap="round" opacity="0.88" />
          </>
        )}
        {mood === "idle" && (
          <>
            <path d="M13.5 22.3 L17 22.3 M21 22.3 L24.5 22.3" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.88" />
            <path d="M17.6 25.7 Q19 26.4 20.4 25.7" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.72" />
          </>
        )}
      </g>

      <g>
        <circle cx="32.2" cy="32.2" r="6" fill={theme.badge} stroke={theme.bg} strokeWidth="2" />
        {mood === "success" && <path d="M29.7 32.2 L31.4 33.9 L34.9 30.4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
        {mood === "failed" && <path d="M30.2 30.2 L34.2 34.2 M34.2 30.2 L30.2 34.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />}
        {mood === "warning" && (
          <g>
            <path d="M32.2 29.6 L32.2 32.7" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="32.2" cy="34.8" r="0.95" fill="#FFFFFF" />
          </g>
        )}
        {mood === "running" && <circle cx="32.2" cy="32.2" r="2.1" fill="#FFFFFF" className="tuanzi-run-pulse" />}
        {mood === "idle" && <path d="M30.1 32.2 L34.3 32.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />}
      </g>
    </svg>
  );
}
