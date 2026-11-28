/**
 * 个人 IP「小团子（墨墨）」弹跳加载器：
 * 绿芽小团子弹性蹦跳 + 地面阴影呼吸 + 绿芽摇曳 + 好奇眨眼张望 + 三点律动。
 */

export function TuanziLoader({ size = "md", label }: { size?: "sm" | "md" | "lg"; label?: string }) {
  const px = size === "sm" ? 48 : size === "lg" ? 72 : 60;
  return (
    <div
      className="flex flex-col items-center justify-center gap-2.5 select-none"
      role="status"
      aria-label={label || "加载中"}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 88 88"
        fill="none"
        className="overflow-visible"
        aria-hidden="true"
        focusable="false"
      >
        <circle className="tuanzi-loader-halo" cx="44" cy="46" r="30" fill="currentColor" opacity="0.06" />
        <ellipse className="tuanzi-loader-shadow" cx="44" cy="74" rx="16.5" ry="3.2" fill="currentColor" />
        <path
          className="tuanzi-loader-spark"
          d="M68 24 L69.3 27.2 L72.5 28.5 L69.3 29.8 L68 33 L66.7 29.8 L63.5 28.5 L66.7 27.2 Z"
          fill="#6265DC"
        />
        <circle className="tuanzi-loader-dot-accent" cx="20" cy="30" r="2.2" fill="#22B573" />

        <g className="tuanzi-loader-hop">
          <g className="tuanzi-loader-sprout">
            <path d="M44 33 C44 28.2 44.8 24.8 46.2 21.6" stroke="#159A5D" strokeWidth="2.3" strokeLinecap="round" />
            <path d="M46 23.4 C49.4 18 57.6 18.8 56.8 23.4 C52.8 26.8 48 26.4 46 23.4 Z" fill="#22B573" />
            <path d="M45 25.4 C42.2 21 36 22 36.5 25.2 C39.6 27.8 43.2 27.6 45 25.4 Z" fill="#5FD39A" />
          </g>
          <ellipse cx="23.5" cy="54.5" rx="3.4" ry="5" fill="#111113" stroke="rgba(255,255,255,0.22)" strokeWidth="1.4" transform="rotate(-18 23.5 54.5)" />
          <ellipse cx="64.5" cy="54.5" rx="3.4" ry="5" fill="#111113" stroke="rgba(255,255,255,0.22)" strokeWidth="1.4" transform="rotate(18 64.5 54.5)" />
          <path
            d="M44 31.5 C57.2 31.5 65 40.4 65 52 C65 62.6 57.2 68.5 44 68.5 C30.8 68.5 23 62.6 23 52 C23 40.4 30.8 31.5 44 31.5 Z"
            fill="#111113"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.6"
          />
          <g className="tuanzi-loader-eyes">
            <ellipse cx="37.2" cy="49.5" rx="4.8" ry="5.8" fill="#FFFFFF" />
            <ellipse cx="50.8" cy="49.5" rx="4.8" ry="5.8" fill="#FFFFFF" />
            <g className="tuanzi-loader-pupils">
              <circle cx="37.2" cy="49.5" r="2.45" fill="#111113" />
              <circle cx="50.8" cy="49.5" r="2.45" fill="#111113" />
              <circle cx="38.2" cy="48.1" r="0.9" fill="#FFFFFF" />
              <circle cx="51.8" cy="48.1" r="0.9" fill="#FFFFFF" />
            </g>
          </g>
          <path d="M41.2 58.6 Q44 61.1 46.8 58.6" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" opacity="0.82" />
        </g>
      </svg>

      {label ? (
        <div className="flex items-center gap-1.5 text-[13px] text-ink-secondary">
          <span>{label}</span>
          <span className="inline-flex items-center gap-0.5" aria-hidden="true">
            <i className="tuanzi-wave-dot tuanzi-dot-a" />
            <i className="tuanzi-wave-dot tuanzi-dot-b" />
            <i className="tuanzi-wave-dot tuanzi-dot-c" />
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <i className="tuanzi-wave-dot tuanzi-dot-a" />
          <i className="tuanzi-wave-dot tuanzi-dot-b" />
          <i className="tuanzi-wave-dot tuanzi-dot-c" />
        </div>
      )}
    </div>
  );
}
