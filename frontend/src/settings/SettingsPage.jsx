import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, IconButton } from "../ui";
import { useFocusTrap } from "../shell/hooks.js";
import { prefersReducedMotion } from "../motion.js";
import { useEdgeFadeX } from "../scroll.js";
import ProfileSection from "./ProfileSection.jsx";
import AppearanceSection from "./AppearanceSection.jsx";
import DataSection from "./DataSection.jsx";
import UsageSection from "./UsageSection.jsx";
import { MemoryDefaultsSection, ShortcutsSection } from "./OtherSections.jsx";
import PersonasSection from "./PersonasSection.jsx";
import "./settings.css";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: "user" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "memory", label: "Memory defaults", icon: "layers" },
  { id: "personas", label: "Personas", icon: "users" },
  { id: "usage", label: "Usage", icon: "fileText" },
  { id: "data", label: "Data and privacy", icon: "shield" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
];
const EXIT_MS = 170; // about 60% of the 280ms enter

// Full-screen settings sheet. Opens from the account menu or Cmd/Ctrl+, ; Esc or the back button closes it.
export default function SettingsPage({ open, onClose, personas, mod, keys, onChatsChanged, onPersonasChanged }) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const [section, setSection] = useState("profile");
  const root = useRef(null);
  const nav = useRef(null);
  useEdgeFadeX(nav); // phones: the section tabs scroll sideways, the fade shows there are more
  const ind = useRef(null);
  const [indReady, setIndReady] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return undefined;
    }
    if (!mounted) return undefined;
    setClosing(true);
    const id = setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, prefersReducedMotion() ? 0 : EXIT_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useFocusTrap(root, open && mounted, onClose, () => !!document.querySelector(".sp-crop")); // the photo cropper has its own trap

  // Body does not scroll under the sheet
  useEffect(() => {
    if (!mounted) return undefined;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, [mounted]);

  // The one sliding marker: a 2px accent bar beside the item (desktop) / a pill behind it (phones). Moves by transform only.
  const place = () => {
    const el = nav.current?.querySelector('[aria-current="page"]');
    const m = ind.current;
    if (!el || !m) return;
    m.style.width = `${el.offsetWidth}px`;
    m.style.height = `${el.offsetHeight}px`;
    m.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
    el.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "auto" });
  };
  useLayoutEffect(() => {
    if (!mounted) return;
    place();
    setIndReady(true);
  });
  useEffect(() => {
    if (!mounted || !nav.current) return undefined;
    const ro = new ResizeObserver(place);
    ro.observe(nav.current);
    return () => ro.disconnect();
  }, [mounted, section]);

  if (!mounted) return null;

  const onNavKey = (e) => {
    const i = SECTIONS.findIndex((s) => s.id === section);
    const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const next = dir ? SECTIONS[(i + dir + SECTIONS.length) % SECTIONS.length] : e.key === "Home" ? SECTIONS[0] : e.key === "End" ? SECTIONS[SECTIONS.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    setSection(next.id);
    requestAnimationFrame(() => nav.current?.querySelector(`[data-id="${next.id}"]`)?.focus());
  };

  return (
    <div className="sp" ref={root} role="dialog" aria-modal="true" aria-labelledby="sp-title" data-closing={closing || undefined} tabIndex={-1}>
      <header className="sp__bar">
        <IconButton label="Back to chat" onClick={onClose}>
          <Icon name="arrowLeft" size="bar" />
        </IconButton>
        <h2 id="sp-title" className="display sp__title">Settings</h2>
      </header>
      <div className="sp__body">
        <nav className="sp__nav" aria-label="Settings sections" ref={nav} onKeyDown={onNavKey}>
          <span className="sp__ind" ref={ind} data-ready={indReady || undefined} aria-hidden="true" />
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              data-id={s.id}
              className="ui-sp-nav"
              aria-current={section === s.id ? "page" : undefined}
              tabIndex={section === s.id ? 0 : -1}
              onClick={() => setSection(s.id)}
            >
              <Icon name={s.icon} />
              <span>{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="sp__scroll">
          <div className="sp__content" key={section}>
            {section === "profile" && <ProfileSection />}
            {section === "appearance" && <AppearanceSection />}
            {section === "memory" && <MemoryDefaultsSection personas={personas} />}
            {section === "personas" && <PersonasSection personas={personas} onChanged={onPersonasChanged} />}
            {section === "usage" && <UsageSection />}
            {section === "data" && <DataSection onChatsChanged={onChatsChanged} />}
            {section === "shortcuts" && <ShortcutsSection mod={mod} keys={keys} />}
          </div>
        </div>
      </div>
    </div>
  );
}
