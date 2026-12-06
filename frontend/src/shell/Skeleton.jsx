// Placeholder block. Solid --skeleton tone, pulses with opacity only (static under reduced motion).
export function Skeleton({ w, h = 12, r, className = "", style }) {
  return <span className={["skeleton", className].filter(Boolean).join(" ")} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

// Chat-list rows: a title bar (62%) and a dot
export function SidebarSkeleton({ rows = 6 }) {
  return (
    <div className="sk-list fade-in" role="status" aria-label="Loading chats">
      <Skeleton w={64} h={10} className="sk-label" />
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          <Skeleton w="62%" h={13} />
          <Skeleton w={8} h={8} r="var(--r-full)" className="sk-dot" />
        </div>
      ))}
    </div>
  );
}

// Message turns: avatar circle + 3 lines (92% / 78% / 54%)
export function MessagesSkeleton({ turns = 3 }) {
  return (
    <div className="sk-messages fade-in" role="status" aria-label="Loading messages">
      {Array.from({ length: turns }, (_, i) => (
        <div className="sk-turn" key={i}>
          <Skeleton w={28} h={28} r="var(--r-full)" className="sk-avatar" />
          <div className="sk-lines">
            <Skeleton w="92%" h={13} />
            <Skeleton w="78%" h={13} />
            <Skeleton w="54%" h={13} />
          </div>
        </div>
      ))}
    </div>
  );
}

// Memory entity rows: dot + 2 lines
export function EntityRowsSkeleton({ rows = 5 }) {
  return (
    <div className="mem-skel fade-in" role="status" aria-label="Loading memory">
      {[62, 80, 48, 72, 56].slice(0, rows).map((w, i) => (
        <div key={i} className="mem-skel__row">
          <Skeleton w={8} h={8} r="var(--r-full)" />
          <div className="mem-skel__text">
            <Skeleton w={`${w}%`} h={13} />
            <Skeleton w={`${Math.min(96, w + 18)}%`} h={11} />
          </div>
        </div>
      ))}
    </div>
  );
}

// Summary: 5 lines
export function SummarySkeleton() {
  return (
    <div className="mem-skel mem-skel--lines fade-in" role="status" aria-label="Loading summary">
      {["96%", "88%", "92%", "78%", "46%"].map((w, i) => (
        <Skeleton key={i} w={w} h={14} />
      ))}
    </div>
  );
}

// Graph: a 120px circle outline and 3 dots (outline only, no fill)
export function GraphSkeleton() {
  return (
    <div className="gr-pending fade-in" role="status" aria-label="Loading graph">
      <svg className="skeleton-pulse" viewBox="0 0 160 140" width="160" height="140" aria-hidden="true">
        <circle cx="80" cy="70" r="60" />
        <circle className="gr-pending__dot" cx="52" cy="58" r="4" />
        <circle className="gr-pending__dot" cx="98" cy="50" r="4" />
        <circle className="gr-pending__dot" cx="82" cy="92" r="4" />
      </svg>
    </div>
  );
}
