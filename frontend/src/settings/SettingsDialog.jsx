import { useEffect, useRef } from "react";
import { Icon, IconButton } from "../ui";
import { ThemeSegmented, useTheme } from "../theme";
import "./settings.css";

// Minimal settings dialog: today it only holds Appearance. Uses the native <dialog>, so focus is
// trapped, Esc closes it, and focus returns to the button that opened it.
export default function SettingsDialog({ open, onClose }) {
  const ref = useRef(null);
  const { preference, resolved } = useTheme();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-dialog settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="settings__head">
        <h2 id="settings-title" className="display settings__title">
          Settings
        </h2>
        <IconButton label="Close settings" onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </div>
      <section className="settings__section" aria-labelledby="settings-appearance">
        <h3 id="settings-appearance" className="label">
          Appearance
        </h3>
        <ThemeSegmented label="Theme" />
        <p className="settings__hint">
          {preference === "system" ? `System follows your device. Showing ${resolved} now.` : `Always ${resolved}, whatever your device uses.`}
        </p>
      </section>
    </dialog>
  );
}
