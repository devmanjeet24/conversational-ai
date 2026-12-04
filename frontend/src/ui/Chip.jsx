export const ENTITY_TYPES = { person: 1, place: 2, organisation: 3, concept: 4, event: 5 };

// entity: person | place | organisation | concept | event (adds a coloured type dot and tint)
export function Chip({ entity, className = "", children, ...rest }) {
  const cls = ["ui-chip", className].filter(Boolean).join(" ");
  return (
    <span className={cls} data-entity={entity ? ENTITY_TYPES[entity] : undefined} {...rest}>
      {children}
    </span>
  );
}
