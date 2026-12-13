// 56px micro-illustrations for the four memory types: stroke 1.5, currentColor, ONE element in accent.
// They rest in their final state. The animations live in welcome.css and run on card hover and once when scrolled into view.
// Only transform and opacity are animated (the graph edges "draw" with scaleX, not stroke-dashoffset: DESIGN.md rule 5).

// Knowledge graph geometry: each edge is a line along +x inside a <g> that is translated and rotated onto it, so scaleX draws it from its start.
const NODES = { a: [11, 15], b: [44, 12], c: [29, 30], d: [13, 46] };
const EDGES = [["a", "c"], ["b", "c"], ["c", "d"], ["a", "d"]].map(([from, to]) => {
  const [x1, y1] = NODES[from];
  const [x2, y2] = NODES[to];
  return { x1, y1, len: Math.hypot(x2 - x1, y2 - y1), deg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI };
});

export default function MemoryArt({ id }) {
  return (
    <svg className={`art art--${id}`} width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {id === "buffer" && (
        <>
          <rect className="art-acc" x="6" y="6" width="44" height="44" rx="6" />
          <g className="art__stack">
            <line className="art__b1" x1="14" y1="17" x2="42" y2="17" />
            <line x1="14" y1="25" x2="42" y2="25" />
            <line x1="14" y1="33" x2="42" y2="33" />
            <line x1="14" y1="41" x2="42" y2="41" />
            <line className="art__b5" x1="14" y1="49" x2="42" y2="49" />
          </g>
        </>
      )}
      {id === "summary" && (
        <>
          <line className="art-acc art__s1" x1="10" y1="14" x2="46" y2="14" />
          <line className="art__s2" x1="10" y1="22" x2="46" y2="22" />
          <line className="art__s3" x1="10" y1="30" x2="46" y2="30" />
          <line className="art__s4" x1="10" y1="38" x2="46" y2="38" />
          <line className="art__s5" x1="10" y1="46" x2="46" y2="46" />
        </>
      )}
      {id === "entity" && (
        <>
          <g className="art__chip" style={{ "--d": "0ms" }}>
            <rect x="6" y="10" width="30" height="11" rx="5.5" />
            <circle cx="12" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
          </g>
          <g className="art__chip art-acc" style={{ "--d": "90ms" }}>
            <rect x="20" y="23" width="30" height="11" rx="5.5" />
            <circle cx="26" cy="28.5" r="1.5" fill="currentColor" stroke="none" />
          </g>
          <g className="art__chip" style={{ "--d": "180ms" }}>
            <rect x="8" y="36" width="26" height="11" rx="5.5" />
            <circle cx="14" cy="41.5" r="1.5" fill="currentColor" stroke="none" />
          </g>
        </>
      )}
      {id === "hybrid" && (
        <>
          <line className="art-acc" x1="8" y1="12" x2="48" y2="12" />
          <line x1="8" y1="19" x2="36" y2="19" />
          <g>
            <rect x="8" y="26" width="28" height="10" rx="5" />
            <circle cx="14" cy="31" r="1.5" fill="currentColor" stroke="none" />
          </g>
          <line x1="14" y1="47" x2="42" y2="47" />
          <circle cx="14" cy="47" r="3.5" />
          <circle className="art-acc" cx="42" cy="47" r="3.5" />
        </>
      )}
      {id === "kg" && (
        <>
          {EDGES.map((e, i) => (
            <g key={i} transform={`translate(${e.x1} ${e.y1}) rotate(${e.deg})`}>
              <line className="art__edge" style={{ "--d": `${i * 120}ms` }} x1="0" y1="0" x2={e.len} y2="0" />
            </g>
          ))}
          {Object.entries(NODES).map(([k, [x, y]]) => (
            <circle key={k} className={k === "c" ? "art-acc art__node art__node--hub" : "art__node"} cx={x} cy={y} r={k === "c" ? 5 : 3.5} />
          ))}
        </>
      )}
    </svg>
  );
}
