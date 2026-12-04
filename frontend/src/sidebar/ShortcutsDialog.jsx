import { useEffect, useRef } from "react";
import { Icon, IconButton, Kbd } from "../ui";
import "../settings/settings.css";

// Native <dialog>: focus trap, Esc and the inert page come from the browser.
export default function ShortcutsDialog({ open, onClose, mod, keys }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const groups = [
    {
      title: "Anywhere",
      rows: [
        ["Search chats and commands", [keys.search]],
        ["New chat", [keys.newChat]],
        ["Toggle sidebar", [`${mod}B`]],
        ["Toggle memory panel", [`${mod}.`]],
      ],
    },
    {
      title: "Lists and menus",
      rows: [
        ["Move between chats or results", ["↑", "↓"]],
        ["Open the selected item", ["Enter"]],
        ["Close", ["Esc"]],
      ],
    },
    {
      title: "Message box",
      rows: [
        ["Send", ["Enter"]],
        ["New line", ["Shift", "Enter"]],
      ],
    },
  ];

  return (
    <dialog ref={ref} className="ui-dialog settings" aria-labelledby="shortcuts-title" onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings__head">
        <h2 id="shortcuts-title" className="display settings__title">Keyboard shortcuts</h2>
        <IconButton label="Close shortcuts" onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </div>
      {groups.map((g) => (
        <section key={g.title} className="settings__section">
          <h3 className="label">{g.title}</h3>
          <dl className="shortcuts">
            {g.rows.map(([name, combo]) => (
              <div className="shortcuts__row" key={name}>
                <dt>{name}</dt>
                <dd>{combo.map((k) => <Kbd key={k}>{k}</Kbd>)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </dialog>
  );
}
