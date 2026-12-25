import { Icon, Menu } from "../ui";
import { MEMORY_NOTE, MEMORY_TYPES, memoryRichItems } from "../memoryTypes.js";
import MemoryIllustration from "./MemoryIllustration.jsx";

// "Memory: Hybrid v" in the message box. Opens the five memory types as a listbox (arrow keys, Home / End, Esc to close).
// It changes the open chat's memory, or, on the welcome screen, the one the next new chat will get.
export default function MemoryChip({ value, onChange, disabled, side = "bottom" }) {
  const current = MEMORY_TYPES.find((m) => m.id === value) || MEMORY_TYPES[0];
  return (
    <Menu
      variant="listbox"
      label="Memory type"
      className="mem-menu"
      side={side}
      align="start"
      items={memoryRichItems(current.id, onChange, (id) => <MemoryIllustration id={id} />)}
      footer={MEMORY_NOTE}
      trigger={(p) => (
        <button {...p} type="button" className="ui-btn ui-btn--ghost ui-btn--sm cmp__mem" disabled={disabled} aria-label={`Change memory type (now ${current.label})`}>
          <span className="cmp__mem-dot" data-mem={current.id} aria-hidden="true" />
          <span className="cmp__mem-key">Memory</span>
          <span className="cmp__mem-val">{current.label}</span>
          <Icon name="chevronDown" size={14} />
        </button>
      )}
    />
  );
}
