// Placeholder block. Solid --skeleton tone, pulses with opacity only (static under reduced motion).
export function Skeleton({ w, h = 12, r, className = "", style }) {
  return <span className={["skeleton", className].filter(Boolean).join(" ")} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

export function SidebarSkeleton({ rows = 6 }) {
  return (
    <div className="sk-list" role="status" aria-label="Loading chats">
      <Skeleton w={64} h={10} className="sk-label" />
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          <Skeleton w={`${48 + ((i * 17) % 40)}%`} h={13} />
        </div>
      ))}
    </div>
  );
}

export function MessagesSkeleton() {
  return (
    <div className="sk-messages fade-in" role="status" aria-label="Loading messages">
      <div className="sk-msg sk-msg--user"><Skeleton w="46%" h={40} r="var(--r-lg)" /></div>
      <div className="sk-msg"><Skeleton w="22%" h={10} /><Skeleton w="100%" h={64} r="var(--r-lg)" /></div>
      <div className="sk-msg sk-msg--user"><Skeleton w="34%" h={40} r="var(--r-lg)" /></div>
      <div className="sk-msg"><Skeleton w="22%" h={10} /><Skeleton w="86%" h={88} r="var(--r-lg)" /></div>
    </div>
  );
}
