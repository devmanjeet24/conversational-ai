import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon.jsx";
import { Kbd } from "./Kbd.jsx";

// Popover menu on the browser's Popover API: it renders in the top layer, so no ancestor can clip it,
// and Esc / click outside close it natively. The trigger is wired with `popovertarget`.
//
//   <Menu label="..." items={[...]} trigger={(p) => <IconButton {...p} label="More"><Icon name="more" /></IconButton>} />
//
// items: { label, icon (name or node), description, shortcut, onSelect(el), danger, disabled,
//          checked (boolean -> menuitemradio), closeOnSelect (default true), badge (a short tag after the label) }
//        | { type: "separator" } | { type: "label", label }
// side: bottom | top | right     align: start | end     matchWidth: at least as wide as the trigger
// variant: "menu" (default, menuitem / menuitemradio) | "listbox" (single choice: option + aria-selected;
//          the trigger gets aria-haspopup="listbox"). Both: arrow keys, Home / End, typeahead.
// footer: a note under the items (inside the popover).
const GAP = 6;
const EDGE = 8;

function place(pop, trigger, { side, align, matchWidth }) {
  const t = trigger.getBoundingClientRect();
  pop.style.minWidth = matchWidth ? `${Math.round(t.width)}px` : "";
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let top;
  let left;
  let used = side;
  if (side === "right") {
    left = t.right + GAP;
    top = t.top;
    if (left + w > vw - EDGE) left = t.left - w - GAP;
  } else {
    top = side === "top" ? t.top - h - GAP : t.bottom + GAP;
    if (side === "top" && top < EDGE && t.bottom + GAP + h <= vh - EDGE) {
      top = t.bottom + GAP;
      used = "bottom";
    } else if (side === "bottom" && top + h > vh - EDGE && t.top - h - GAP >= EDGE) {
      top = t.top - h - GAP;
      used = "top";
    }
    left = align === "end" ? t.right - w : t.left;
  }
  left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
  top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
  // Origin-aware motion: grow out of the trigger
  const ox = Math.max(0, Math.min(w, t.left + t.width / 2 - left));
  const oy = side === "right" ? Math.max(0, Math.min(h, t.top + t.height / 2 - top)) : used === "top" ? h : 0;
  pop.style.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.dataset.side = used;
}

const focusable = (pop) => [...pop.querySelectorAll('[role^="menuitem"]:not(:disabled), [role="option"]:not(:disabled)')];
const isChecked = (el) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true";

export function Menu({ trigger, items, label, side = "bottom", align = "end", matchWidth = false, variant = "menu", footer = null, onOpenChange, className = "" }) {
  const id = useId();
  const popRef = useRef(null);
  const [open, setOpen] = useState(false);
  const notify = useRef(onOpenChange);
  notify.current = onOpenChange;
  const typed = useRef({ text: "", at: 0 });
  const listbox = variant === "listbox";

  useEffect(() => {
    const pop = popRef.current;
    if (!pop) return;
    // Hidden again before every open, so it never flashes at its old position
    const onBefore = (e) => {
      if (e.newState === "open") delete pop.dataset.placed;
    };
    const onToggle = (e) => {
      if (e.newState === "open") {
        const trg = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
        if (trg) place(pop, trg, { side, align, matchWidth });
        pop.dataset.placed = "true"; // hidden until positioned, so it never flashes in the wrong place
        setOpen(true);
        notify.current?.(true);
        const list = focusable(pop);
        (list.find(isChecked) || list[0])?.focus();
      } else {
        setOpen(false);
        notify.current?.(false);
        // Safari does not focus a button when it is clicked, so the popover has no "previously focused" element to return to
        const trg = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
        const a = document.activeElement;
        if (trg && (!a || a === document.body || pop.contains(a) || a.matches?.('main, [tabindex="-1"]:not(input, textarea, select)'))) trg.focus({ preventScroll: true });
      }
    };
    pop.addEventListener("beforetoggle", onBefore);
    pop.addEventListener("toggle", onToggle);
    return () => {
      pop.removeEventListener("beforetoggle", onBefore);
      pop.removeEventListener("toggle", onToggle);
    };
  }, [id, side, align, matchWidth]);

  const hide = () => popRef.current?.hidePopover?.();

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation(); // the browser closes the popover; a drawer behind it must stay open
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      hide();
      return;
    }
    const list = focusable(popRef.current);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    // Typeahead: typing letters jumps to the next item that starts with them
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      const now = performance.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const from = typed.current.text.length > 1 ? i : i + 1;
      const order = [...list.slice(Math.max(from, 0)), ...list.slice(0, Math.max(from, 0))];
      const hit = order.find((el) => (el.dataset.label || "").toLowerCase().startsWith(typed.current.text));
      if (hit) {
        e.preventDefault();
        hit.focus();
      }
      return;
    }
    const keys = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    list[keys[e.key]].focus();
  };

  const triggerProps = { popovertarget: id, "aria-haspopup": listbox ? "listbox" : "menu", "aria-expanded": open, "aria-controls": id };
  let n = 0; // index among real items, for the stagger

  return (
    <>
      {trigger(triggerProps)}
      <div ref={popRef} id={id} popover="auto" role={listbox ? "listbox" : "menu"} aria-label={label} aria-describedby={footer ? `${id}-note` : undefined} className={["ui-menu", className].filter(Boolean).join(" ")} onKeyDown={onKeyDown}>
        {items.map((it, i) => {
          if (it.type === "separator") return <div key={`sep-${i}`} role="separator" className="ui-menu__sep" />;
          if (it.type === "label") return <div key={`lab-${i}`} role="presentation" className="ui-menu__label">{it.label}</div>;
          const radio = typeof it.checked === "boolean";
          const idx = n++;
          return (
            <button
              key={it.id ?? `${it.label}-${i}`}
              type="button"
              role={listbox ? "option" : radio ? "menuitemradio" : "menuitem"}
              aria-checked={!listbox && radio ? it.checked : undefined}
              aria-selected={listbox ? !!it.checked : undefined}
              tabIndex={-1}
              disabled={it.disabled}
              className="ui-menu__item"
              data-label={it.label}
              data-i={idx < 6 ? idx : undefined}
              style={idx < 6 ? { "--i": idx } : undefined}
              data-danger={it.danger || undefined}
              onClick={(e) => {
                const el = e.currentTarget;
                if (it.closeOnSelect !== false) hide();
                it.onSelect?.(el);
              }}
            >
              {it.icon && <span className="ui-menu__icon">{typeof it.icon === "string" ? <Icon name={it.icon} /> : it.icon}</span>}
              <span className="ui-menu__text">
                <span className="ui-menu__name">{it.label}{it.badge && <span className="ui-menu__badge">{it.badge}</span>}</span>
                {it.description && <span className="ui-menu__desc">{it.description}</span>}
              </span>
              {it.shortcut && <Kbd>{it.shortcut}</Kbd>}
              {radio && it.checked && <Icon name="check" className="ui-menu__check" />}
            </button>
          );
        })}
        {footer ? <div className="ui-menu__note" id={`${id}-note`}>{footer}</div> : null}
      </div>
    </>
  );
}
