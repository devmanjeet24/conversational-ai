import { bucketIndex } from "./helpers.js";

// The triples as a clean list: subject chip -> relation -> object chip
export default function GraphList({ nodes, links, onPick }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chip = (id) => {
    const n = byId.get(id);
    return (
      <button type="button" className="ui-mem-node" data-entity={bucketIndex(n?.type)} onClick={() => onPick(id)}>
        <span className="mem-dot" aria-hidden="true" />
        {n?.label || id}
      </button>
    );
  };
  return (
    <ul className="gl">
      {links.map((l, i) => (
        <li key={`${l.source}|${l.label}|${l.target}|${i}`} className="gl__row mem-stagger" style={{ "--i": Math.min(i + 1, 8) }}>
          {chip(l.source)}
          <span className="gl__rel">
            <span className="gl__line" aria-hidden="true" />
            {l.label}
            <span className="gl__arrow" aria-hidden="true">→</span>
          </span>
          {chip(l.target)}
        </li>
      ))}
    </ul>
  );
}
