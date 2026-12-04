import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon.jsx";
import { Kbd } from "./Kbd.jsx";

// Popover menu on the browser's Popover API: it renders in the top layer, so no ancestor can clip it,
// and Esc / click outside close it natively. The trigger is wired with `popovertarget`.
//
//   <Menu label="..." items={[...]} trigger={(p) => <IconButton {...p} label="More"><Icon name="more" /></IconButton>} />
//
// items: { label, icon (name or node), description, shortcut, onSelect(el), danger, disabled,
//          checked (boolean -> menuitemradio), closeOnSelect (default true) }
//        | { type: "separator" } | { type: "label", label }
// side: bottom | top | right     align: start | end     matchWidth: at least as wide as the trigger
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
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.dataset.side = used;
}

const focusable = (pop) => [...pop.querySelectorAll('[role^="menuitem"]:not(:disabled)')];

export function Menu({ trigger, items, label, side = "bottom", align = "end", matchWidth = false, onOpenChange, className = "" }) {
  const id = useId();
  const popRef = useRef(null);
  const [open, setOpen] = useState(false);
  const notify = useRef(onOpenChange);
  notify.current = onOpenChange;

  useEffect(() => {
    const pop = popRef.current;
    if (!pop) return;
    const onToggle = (e) => {
      if (e.newState === "open") {
        const trg = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`);
        if (trg) place(pop, trg, { side, align, matchWidth });
        pop.dataset.placed = "true"; // hidden until positioned, so it never flashes in the wrong place
        setOpen(true);
        notify.current?.(true);
        const list = focusable(pop);
        (list.find((el) => el.getAttribute("aria-checked") === "true") || list[0])?.focus();
      } else {
        delete pop.dataset.placed;
        setOpen(false);
        notify.current?.(false);
      }
    };
    pop.addEventListener("toggle", onToggle);
    return () => pop.removeEventListener("toggle", onToggle);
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
    const keys = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    list[keys[e.key]].focus();
  };

  const triggerProps = { popovertarget: id, "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": id };

  return (
    <>
      {trigger(triggerProps)}
      <div ref={popRef} id={id} popover="auto" role="menu" aria-label={label} className={["ui-menu", className].filter(Boolean).join(" ")} onKeyDown={onKeyDown}>
        {items.map((it, i) => {
          if (it.type === "separator") return <div key={`sep-${i}`} role="separator" className="ui-menu__sep" />;
          if (it.type === "label") return <div key={`lab-${i}`} role="presentation" className="ui-menu__label">{it.label}</div>;
          const radio = typeof it.checked === "boolean";
          return (
            <button
              key={it.id ?? `${it.label}-${i}`}
              type="button"
              role={radio ? "menuitemradio" : "menuitem"}
              aria-checked={radio ? it.checked : undefined}
              tabIndex={-1}
              disabled={it.disabled}
              className="ui-menu__item"
              data-danger={it.danger || undefined}
              onClick={(e) => {
                const el = e.currentTarget;
                if (it.closeOnSelect !== false) hide();
                it.onSelect?.(el);
              }}
            >
              {it.icon && <span className="ui-menu__icon">{typeof it.icon === "string" ? <Icon name={it.icon} /> : it.icon}</span>}
              <span className="ui-menu__text">
                <span>{it.label}</span>
                {it.description && <span className="ui-menu__desc">{it.description}</span>}
              </span>
              {it.shortcut && <Kbd>{it.shortcut}</Kbd>}
              {radio && it.checked && <Icon name="check" className="ui-menu__check" />}
            </button>
          );
        })}
      </div>
    </>
  );
}
