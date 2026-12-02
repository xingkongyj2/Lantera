export type InboxEmblemKind = "waiting" | "working" | "finished";

const HALO_COLORS: Record<InboxEmblemKind, string> = {
  waiting: "var(--identity-orange)",
  working: "var(--identity-green)",
  finished: "var(--identity-blue)",
};

/** Original Tuanzi mini-scenes for the Inbox workbench summary cards. */
export function InboxStatusEmblem({
  kind,
  count = 0,
  active = false,
  size = 46,
}: {
  kind: InboxEmblemKind;
  count?: number;
  active?: boolean;
  size?: number;
}) {
  const accent = HALO_COLORS[kind];
  const haloOpacity = active ? 0.2 : count > 0 ? 0.14 : 0.09;
  const muted = count === 0 && !active;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      data-inbox-emblem={kind}
      className="shrink-0 overflow-visible select-none"
      aria-hidden="true"
      focusable="false"
    >
      {kind === "waiting" && (
        <g>
          <ellipse cx="22" cy="27" rx="18" ry="13.5" transform="rotate(-16 22 27)" fill={accent} opacity={haloOpacity} />
          <ellipse cx="19" cy="40.5" rx="11" ry="2" fill="currentColor" opacity="0.08" />

          <g className={count > 0 ? "tuanzi-bob" : undefined}>
            <g transform="rotate(9 19 15)">
              <path d="M19 15.2 C19 12.6 19.6 10.6 20.6 8.8" stroke="#159A5D" strokeWidth="1.9" strokeLinecap="round" />
              <path d="M20.5 9.6 C22.8 6.8 27.2 7.5 26.6 10.2 C24.3 12.2 21.6 11.7 20.5 9.6 Z" fill="#22B573" />
              <path d="M19.6 11.1 C17.7 8.8 14 9.5 14.4 11.4 C16.1 13 18.4 12.7 19.6 11.1 Z" fill="#5FD39A" />
            </g>
            <ellipse cx="7.8" cy="27.2" rx="2.1" ry="3.1" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(-18 7.8 27.2)" />
            <ellipse cx="30" cy="27" rx="2.1" ry="3.1" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(18 30 27)" />
            <path
              d="M19 15 C26.6 15 30.8 19.9 30.8 26 C30.8 32 26.4 35.8 19 35.8 C11.6 35.8 7.2 32 7.2 26 C7.2 19.9 11.4 15 19 15 Z"
              fill="#141417"
              stroke="rgb(255 255 255 / 0.2)"
              strokeWidth="1.2"
            />
            <circle cx="15.4" cy="24.2" r="2.55" fill="#FFFFFF" />
            <circle cx="22.8" cy="24.2" r="2.55" fill="#FFFFFF" />
            <circle cx="16.2" cy="24.3" r="1.25" fill="#141417" />
            <circle cx="23.6" cy="24.3" r="1.25" fill="#141417" />
            <circle cx="16.7" cy="23.7" r="0.48" fill="#FFFFFF" />
            <circle cx="24.1" cy="23.7" r="0.48" fill="#FFFFFF" />
            <circle cx="19.3" cy="29.1" r="1.2" stroke="#FFFFFF" strokeWidth="1.35" opacity="0.9" />
          </g>

          <g transform="rotate(9 35.5 30.5)">
            <rect
              x="27"
              y="21"
              width="16"
              height="18.5"
              rx="4.2"
              fill="var(--color-card, #ffffff)"
              stroke="color-mix(in srgb, var(--color-ink, #141417) 14%, transparent)"
              strokeWidth="1.3"
            />
            <rect x="30" y="25.2" width="7.2" height="2.4" rx="1.2" fill={accent} opacity={muted ? 0.65 : 0.92} />
            <rect x="30" y="30" width="10" height="2" rx="1" fill="currentColor" opacity="0.14" />
            <rect x="30" y="34" width="7.8" height="2" rx="1" fill="currentColor" opacity="0.1" />
          </g>
          <circle
            cx="40.8"
            cy="20.4"
            r="3.2"
            fill={accent}
            stroke="var(--color-menu, #ffffff)"
            strokeWidth="1.6"
            className={count > 0 ? "tuanzi-run-pulse" : undefined}
            opacity={muted ? 0.55 : 1}
          />
        </g>
      )}

      {kind === "working" && (
        <g>
          <ellipse cx="23" cy="27" rx="18" ry="13.5" transform="rotate(-10 23 27)" fill={accent} opacity={haloOpacity} />
          <path d="M8.5 31.5 C7.8 20.5 15 11.5 27.5 10.5" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2.5 3.2" opacity={muted ? 0.32 : 0.55} />
          <ellipse cx="22.5" cy="40.5" rx="11.5" ry="2" fill="currentColor" opacity="0.08" />

          <g className={count > 0 ? "tuanzi-run-bob" : undefined}>
            <g transform="rotate(-11 22 14.5)">
              <path d="M22 14.6 C22 12 22.6 10 23.6 8.2" stroke="#159A5D" strokeWidth="1.9" strokeLinecap="round" />
              <path d="M23.5 9 C25.8 6.2 30.2 6.9 29.6 9.6 C27.3 11.6 24.6 11.1 23.5 9 Z" fill="#22B573" />
              <path d="M22.6 10.5 C20.7 8.2 17 8.9 17.4 10.8 C19.1 12.4 21.4 12.1 22.6 10.5 Z" fill="#5FD39A" />
            </g>
            <g transform="rotate(-4 22.5 26)">
              <ellipse cx="10.8" cy="28.2" rx="2.2" ry="3.2" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(-28 10.8 28.2)" />
              <ellipse cx="34.2" cy="24.2" rx="2.2" ry="3.2" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(34 34.2 24.2)" />
              <path
                d="M22.5 14.6 C30.1 14.6 34.4 19.6 34.4 25.8 C34.4 31.8 30 35.6 22.5 35.6 C15 35.6 10.6 31.8 10.6 25.8 C10.6 19.6 14.9 14.6 22.5 14.6 Z"
                fill="#141417"
                stroke="rgb(255 255 255 / 0.2)"
                strokeWidth="1.2"
              />
              <ellipse cx="18.7" cy="24" rx="2.35" ry="2.75" fill="#FFFFFF" />
              <ellipse cx="26.5" cy="24" rx="2.35" ry="2.75" fill="#FFFFFF" />
              <circle cx="19.3" cy="23.4" r="1.2" fill="#141417" />
              <circle cx="27.1" cy="23.4" r="1.2" fill="#141417" />
              <circle cx="19.8" cy="22.8" r="0.46" fill="#FFFFFF" />
              <circle cx="27.6" cy="22.8" r="0.46" fill="#FFFFFF" />
              <path d="M20.6 28.6 Q22.5 30.2 24.4 28.6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.9" />
            </g>
          </g>

          <path
            className={count > 0 ? "tuanzi-loader-spark" : undefined}
            d="M38.5 8.5 L39.8 12.1 L43.4 13.4 L39.8 14.7 L38.5 18.3 L37.2 14.7 L33.6 13.4 L37.2 12.1 Z"
            fill={accent}
            opacity={muted ? 0.5 : 0.95}
          />
          <circle cx="40.5" cy="23" r="1.8" fill={accent} opacity={muted ? 0.28 : 0.55} />
        </g>
      )}

      {kind === "finished" && (
        <g>
          <ellipse cx="22.5" cy="27" rx="18" ry="13.5" transform="rotate(12 22.5 27)" fill={accent} opacity={haloOpacity} />
          <ellipse cx="19.5" cy="40.5" rx="11.2" ry="2" fill="currentColor" opacity="0.08" />

          <g>
            <path d="M20 14.8 C20 12.2 20.6 10.2 21.6 8.4" stroke="#159A5D" strokeWidth="1.9" strokeLinecap="round" />
            <path d="M21.5 9.2 C23.8 6.4 28.2 7.1 27.6 9.8 C25.3 11.8 22.6 11.3 21.5 9.2 Z" fill="#22B573" />
            <path d="M20.6 10.7 C18.7 8.4 15 9.1 15.4 11 C17.1 12.6 19.4 12.3 20.6 10.7 Z" fill="#5FD39A" />
            <ellipse cx="8.8" cy="26.8" rx="2.1" ry="3.1" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(-18 8.8 26.8)" />
            <ellipse cx="31.2" cy="26.8" rx="2.1" ry="3.1" fill="#141417" stroke="rgb(255 255 255 / 0.2)" strokeWidth="1.1" transform="rotate(18 31.2 26.8)" />
            <path
              d="M20 14.6 C27.6 14.6 31.8 19.5 31.8 25.6 C31.8 31.6 27.4 35.4 20 35.4 C12.6 35.4 8.2 31.6 8.2 25.6 C8.2 19.5 12.4 14.6 20 14.6 Z"
              fill="#141417"
              stroke="rgb(255 255 255 / 0.2)"
              strokeWidth="1.2"
            />
            <path d="M13.9 24.4 Q16 21.8 18.1 24.4" stroke="#FFFFFF" strokeWidth="1.95" strokeLinecap="round" />
            <path d="M21.9 24.4 Q24 21.8 26.1 24.4" stroke="#FFFFFF" strokeWidth="1.95" strokeLinecap="round" />
            <ellipse cx="13" cy="26.9" rx="1.75" ry="1.1" fill="#FF8DA6" opacity="0.62" />
            <ellipse cx="27" cy="26.9" rx="1.75" ry="1.1" fill="#FF8DA6" opacity="0.62" />
            <path d="M18.1 27.6 Q20 29.4 21.9 27.6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.92" />
          </g>

          <g>
            <circle
              cx="35.6"
              cy="32.6"
              r="7.1"
              fill={accent}
              stroke="var(--color-menu, #ffffff)"
              strokeWidth="1.8"
              opacity={muted ? 0.65 : 1}
            />
            <path
              d="M32.6 32.6 L34.7 34.7 L38.8 30.6"
              stroke="#FFFFFF"
              strokeWidth="1.95"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      )}
    </svg>
  );
}
