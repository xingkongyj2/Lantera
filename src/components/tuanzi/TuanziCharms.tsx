/**
 * 三枚主 IP「绿芽小团子（墨墨）」迷你场景插画：
 * 1. 数据分析小团子  2. 流程编排小团子  3. 规则与记忆小团子
 */

export function TuanziCharms({ className }: { className?: string }) {
  return (
    <div className={["flex items-center justify-center gap-5 select-none", className ?? ""].filter(Boolean).join(" ")} aria-hidden="true">
      {/* 1. 看表分析 */}
      <div className="tuanzi-charm tuanzi-charm-1 transition-transform duration-200 hover:-translate-y-1 hover:scale-105" title="数据分析">
        <svg className="size-[58px] overflow-visible" viewBox="0 0 64 64" fill="none" focusable="false">
          <rect x="6" y="8" width="52" height="50" rx="17" fill="#F4F3EE" />
          <g transform="rotate(9 42 25)">
            <rect x="30" y="11" width="25" height="27" rx="6" fill="#FFFFFF" stroke="#E2E0D9" strokeWidth="1.4" />
            <path d="M30 17 A6 6 0 0 1 36 11 H49 A6 6 0 0 1 55 17 V18.5 H30 Z" fill="#22B573" />
            <rect x="34" y="22" width="6" height="3.5" rx="1.2" fill="#D4F2E3" />
            <rect x="42" y="22" width="9" height="3.5" rx="1.2" fill="#ECEAE3" />
            <rect x="34" y="28" width="6" height="3.5" rx="1.2" fill="#ECEAE3" />
            <rect x="42" y="28" width="9" height="3.5" rx="1.2" fill="#D4F2E3" />
          </g>
          <ellipse cx="27.5" cy="53" rx="13" ry="2.2" fill="#18181B" opacity="0.09" />
          <g transform="rotate(6 27.5 27)">
            <path d="M27.5 27 C27.5 24.4 27.9 22.4 28.7 20.4" stroke="#159A5D" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M28.7 21.6 C30.8 18 36 18.6 35.5 21.4 C33 23.6 30 23.4 28.7 21.6 Z" fill="#22B573" />
            <path d="M28.1 22.8 C26.3 20 22.5 20.6 22.8 22.6 C24.7 24.2 26.9 24.1 28.1 22.8 Z" fill="#5FD39A" />
          </g>
          <ellipse cx="14" cy="43" rx="2.5" ry="3.7" fill="#18181B" transform="rotate(-22 14 43)" />
          <ellipse cx="41.5" cy="39.5" rx="2.5" ry="3.8" fill="#18181B" transform="rotate(42 41.5 39.5)" />
          <path d="M27.5 26 C36.5 26 42 32 42 40 C42 47.4 36.5 51.5 27.5 51.5 C18.5 51.5 13 47.4 13 40 C13 32 18.5 26 27.5 26 Z" fill="#18181B" />
          <g className="tuanzi-blink">
            <ellipse cx="23" cy="38.4" rx="3.4" ry="4.1" fill="#FFFFFF" />
            <ellipse cx="32" cy="38.4" rx="3.4" ry="4.1" fill="#FFFFFF" />
            <circle cx="24.3" cy="37.6" r="1.75" fill="#18181B" />
            <circle cx="33.3" cy="37.6" r="1.75" fill="#18181B" />
            <circle cx="25" cy="36.7" r="0.66" fill="#FFFFFF" />
            <circle cx="34" cy="36.7" r="0.66" fill="#FFFFFF" />
          </g>
          <path d="M25.8 44.8 Q27.5 46.4 29.2 44.8" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" opacity="0.78" />
          <circle cx="52.5" cy="40.5" r="5" fill="#22B573" />
          <path d="M50.3 40.5 L51.8 42 L54.8 39" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      {/* 2. 连线编排 */}
      <div className="tuanzi-charm tuanzi-charm-2 transition-transform duration-200 hover:-translate-y-1 hover:scale-105" title="流程编排">
        <svg className="size-[58px] overflow-visible" viewBox="0 0 64 64" fill="none" focusable="false">
          <rect x="6" y="8" width="52" height="50" rx="17" fill="#F2F3FD" />
          <path d="M22 18.5 C27 12.5 37 12.5 42 18.5" stroke="#969BF2" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2.5 2.5" />
          <rect x="12" y="16" width="13" height="9" rx="3.5" fill="#FFFFFF" stroke="#D9DCFA" strokeWidth="1.2" />
          <circle cx="18.5" cy="20.5" r="1.8" fill="#6265DC" />
          <rect x="39" y="16" width="13" height="9" rx="3.5" fill="#6265DC" />
          <rect x="43" y="19.6" width="5" height="1.8" rx="0.9" fill="#FFFFFF" />
          <ellipse cx="32" cy="53" rx="13.5" ry="2.2" fill="#18181B" opacity="0.09" />
          <path d="M32 26.5 C32 23.8 32.4 21.8 33.2 19.8" stroke="#159A5D" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M33.2 21 C35.3 17.4 40.5 18 40 20.8 C37.5 23 34.5 22.8 33.2 21 Z" fill="#22B573" />
          <path d="M32.6 22.2 C30.8 19.4 27 20 27.3 22 C29.2 23.6 31.4 23.5 32.6 22.2 Z" fill="#5FD39A" />
          <ellipse cx="18" cy="43" rx="2.6" ry="3.8" fill="#18181B" transform="rotate(-22 18 43)" />
          <ellipse cx="46.5" cy="39" rx="2.6" ry="3.9" fill="#18181B" transform="rotate(36 46.5 39)" />
          <path d="M32 25.5 C41.2 25.5 47 31.8 47 40 C47 47.5 41.2 51.5 32 51.5 C22.8 51.5 17 47.5 17 40 C17 31.8 22.8 25.5 32 25.5 Z" fill="#18181B" />
          <g className="tuanzi-blink" style={{ animationDelay: "1.4s" }}>
            <ellipse cx="27.3" cy="38.2" rx="3.5" ry="4.2" fill="#FFFFFF" />
            <ellipse cx="36.7" cy="38.2" rx="3.5" ry="4.2" fill="#FFFFFF" />
            <circle cx="28.1" cy="37.1" r="1.8" fill="#18181B" />
            <circle cx="37.5" cy="37.1" r="1.8" fill="#18181B" />
            <circle cx="28.8" cy="36.2" r="0.68" fill="#FFFFFF" />
            <circle cx="38.2" cy="36.2" r="0.68" fill="#FFFFFF" />
          </g>
          <path d="M30.2 44.6 Q32 46.4 33.8 44.6" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" opacity="0.78" />
          <path className="tuanzi-loader-spark" d="M52 29 L53.1 32 L56.1 33.1 L53.1 34.2 L52 37.2 L50.9 34.2 L47.9 33.1 L50.9 32 Z" fill="#6265DC" />
        </svg>
      </div>

      {/* 3. 记笔记与记忆 */}
      <div className="tuanzi-charm tuanzi-charm-3 transition-transform duration-200 hover:-translate-y-1 hover:scale-105" title="规则与记忆">
        <svg className="size-[58px] overflow-visible" viewBox="0 0 64 64" fill="none" focusable="false">
          <rect x="6" y="8" width="52" height="50" rx="17" fill="#F4F3EE" />
          <g transform="rotate(-8 23 25)">
            <path d="M11 16 A5 5 0 0 1 16 11 H31 A5 5 0 0 1 36 16 V31 L29.5 37.5 H16 A5 5 0 0 1 11 32.5 Z" fill="#FFFFFF" stroke="#E2E0D9" strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M29.5 37.5 V33 A2 2 0 0 1 31.5 31 H36 Z" fill="#E6E7FC" stroke="#C5C8FA" strokeWidth="1.1" strokeLinejoin="round" />
            <rect x="15.5" y="16.5" width="11" height="2.6" rx="1.3" fill="#6265DC" opacity="0.85" />
            <rect x="15.5" y="22" width="15" height="2.2" rx="1.1" fill="#ECEAE3" />
            <rect x="15.5" y="26.8" width="11" height="2.2" rx="1.1" fill="#ECEAE3" />
          </g>
          <ellipse cx="36.5" cy="53" rx="13" ry="2.2" fill="#18181B" opacity="0.09" />
          <g transform="rotate(-7 36.5 27)">
            <path d="M36.5 27 C36.5 24.4 36.9 22.4 37.7 20.4" stroke="#159A5D" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M37.7 21.6 C39.8 18 45 18.6 44.5 21.4 C42 23.6 39 23.4 37.7 21.6 Z" fill="#22B573" />
            <path d="M37.1 22.8 C35.3 20 31.5 20.6 31.8 22.6 C33.7 24.2 35.9 24.1 37.1 22.8 Z" fill="#5FD39A" />
          </g>
          <ellipse cx="22.5" cy="40.5" rx="2.5" ry="3.8" fill="#18181B" transform="rotate(-38 22.5 40.5)" />
          <ellipse cx="50" cy="43" rx="2.5" ry="3.7" fill="#18181B" transform="rotate(22 50 43)" />
          <g transform="rotate(-32 20 34)">
            <rect x="18" y="27.5" width="3.8" height="11" rx="1.9" fill="#6265DC" />
            <path d="M18.3 38.2 L19.9 41.6 L21.5 38.2 Z" fill="#F5B73B" />
          </g>
          <path d="M36.5 26 C45.5 26 51 32 51 40 C51 47.4 45.5 51.5 36.5 51.5 C27.5 51.5 22 47.4 22 40 C22 32 27.5 26 36.5 26 Z" fill="#18181B" />
          <path d="M29.2 39 Q32 35.8 34.8 39" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M38.2 39 Q41 35.8 43.8 39" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M34.8 44.4 Q36.5 46.2 38.2 44.4" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" opacity="0.78" />
          <path className="tuanzi-loader-dot-accent" d="M51 15 L52 17.6 L54.6 18.6 L52 19.6 L51 22.2 L50 19.6 L47.4 18.6 L50 17.6 Z" fill="#969BF2" />
        </svg>
      </div>
    </div>
  );
}
