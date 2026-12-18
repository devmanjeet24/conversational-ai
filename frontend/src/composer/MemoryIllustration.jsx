// One small picture per memory type (64x44). Each one shows what the memory DOES, so no two look alike:
//   buffer  = the last few messages, stacked        summary = long text shrinking into a short note
//   entity  = tagged chips (person, place, project) kg      = connected dots
//   hybrid  = a bit of all three together
// Colours come from tokens only: the entity colours (--ent-N), the accent and the control border.
const Bar = ({ x, y, w, cls = "" }) => <rect className={`mi__bar ${cls}`} x={x} y={y} width={w} height="2" rx="1" />;

export default function MemoryIllustration({ id }) {
  return (
    <svg className="mi" viewBox="0 0 64 44" width="64" height="44" aria-hidden="true" focusable="false" data-mem={id}>
      {id === "buffer" && (
        <>
          <rect className="mi__box" x="4" y="3" width="36" height="11" rx="5.5" />
          <Bar x="10" y="7.5" w="18" />
          <rect className="mi__box" x="24" y="17" width="36" height="11" rx="5.5" />
          <Bar x="30" y="21.5" w="22" />
          <rect className="mi__box mi__box--hot" x="4" y="31" width="32" height="11" rx="5.5" />
          <Bar x="10" y="35.5" w="14" cls="mi__bar--hot" />
        </>
      )}
      {id === "summary" && (
        <>
          <Bar x="4" y="6" w="26" />
          <Bar x="4" y="12" w="22" />
          <Bar x="4" y="18" w="27" />
          <Bar x="4" y="24" w="20" />
          <Bar x="4" y="30" w="25" />
          <Bar x="4" y="36" w="16" />
          <path className="mi__arrow" d="M35 22h9m-3.5-3.5L44 22l-3.5 3.5" />
          <rect className="mi__box mi__box--hot" x="48" y="14" width="13" height="16" rx="3" />
          <Bar x="51" y="19" w="7" cls="mi__bar--hot" />
          <Bar x="51" y="24" w="5" cls="mi__bar--hot" />
        </>
      )}
      {id === "entity" && (
        <>
          <rect className="mi__box" x="4" y="4" width="30" height="11" rx="5.5" />
          <circle className="mi__dot mi__dot--1" cx="10" cy="9.5" r="2.5" />
          <Bar x="15" y="8.5" w="14" />
          <rect className="mi__box" x="22" y="17" width="38" height="11" rx="5.5" />
          <circle className="mi__dot mi__dot--2" cx="28" cy="22.5" r="2.5" />
          <Bar x="33" y="21.5" w="22" />
          <rect className="mi__box" x="4" y="30" width="26" height="11" rx="5.5" />
          <circle className="mi__dot mi__dot--5" cx="10" cy="35.5" r="2.5" />
          <Bar x="15" y="34.5" w="10" />
        </>
      )}
      {id === "kg" && (
        <>
          <path className="mi__edge" d="M12 12L32 24M12 12L30 8M32 24L52 10M32 24L50 36M32 24L14 35" />
          <circle className="mi__node" cx="12" cy="12" r="4" />
          <circle className="mi__node" cx="30" cy="8" r="3.5" />
          <circle className="mi__node mi__node--hot" cx="32" cy="24" r="5" />
          <circle className="mi__node" cx="52" cy="10" r="4" />
          <circle className="mi__node" cx="50" cy="36" r="4" />
          <circle className="mi__node" cx="14" cy="35" r="3.5" />
        </>
      )}
      {id === "hybrid" && (
        <>
          <Bar x="4" y="5" w="22" />
          <Bar x="4" y="10" w="17" />
          <Bar x="4" y="15" w="20" />
          <rect className="mi__box" x="34" y="3" width="26" height="11" rx="5.5" />
          <circle className="mi__dot mi__dot--1" cx="40" cy="8.5" r="2.5" />
          <Bar x="45" y="7.5" w="10" />
          <path className="mi__edge" d="M12 36L32 26M32 26L52 36M12 36L52 36" />
          <circle className="mi__node" cx="12" cy="36" r="3.5" />
          <circle className="mi__node mi__node--hot" cx="32" cy="26" r="4.5" />
          <circle className="mi__node" cx="52" cy="36" r="3.5" />
        </>
      )}
    </svg>
  );
}
