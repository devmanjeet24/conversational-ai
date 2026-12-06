import { useEffect, useRef, useState } from "react";
import { AiAvatar, Avatar, Badge, Button, Checkbox, Chip, Divider, Icon, IconButton, IconSwap, ICON_NAMES, Input, Kbd, Switch, Textarea, Tooltip } from "./ui";
import { LogoMark, Lockup, Wordmark } from "./brand/Logo.jsx";
import { setGenerating, useGenerating } from "./state/generating.js";
import { ThemeSegmented, ThemeToggle, useTheme } from "./theme";
import "./styleguide.css";

const SURFACES = ["bg", "surface", "sunken", "raised"];
const LINES = ["border", "border-strong", "control-border"];
const TEXTS = ["text", "text-2", "muted"];
const ACCENTS = ["accent", "accent-hover", "accent-soft", "on-accent"];
const SEMANTIC = ["success", "warn", "danger", "success-soft", "warn-soft", "danger-soft"];
const ENTITIES = [
  ["person", "--ent-1", "clay"],
  ["place", "--ent-2", "moss"],
  ["organisation", "--ent-3", "ochre"],
  ["concept", "--ent-4", "slate-teal"],
  ["event", "--ent-5", "plum-grey"],
];
const SIZES = [11, 12, 13, 14, 16, 18, 22, 28, 40];
const SPACES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// Swatch: the displayed value is READ from the live CSS variable, so no hex lives in this file.
function Swatch({ token }) {
  const ref = useRef(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    const read = () => setValue(ref.current ? getComputedStyle(ref.current).backgroundColor : "");
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  return (
    <div className="sg-swatch">
      <div ref={ref} className="sg-swatch__chip" style={{ background: `var(--${token})` }} />
      <div className="sg-swatch__meta">
        <code>--{token}</code>
        <span className="muted-text">{value}</span>
      </div>
    </div>
  );
}

function Group({ title, tokens }) {
  return (
    <div className="sg-group">
      <h3 className="label">{title}</h3>
      <div className="sg-swatches">{tokens.map((t) => <Swatch key={t} token={t} />)}</div>
    </div>
  );
}

function Primitives() {
  const [loading, setLoading] = useState(false);
  const [on, setOn] = useState(true);
  const [ck, setCk] = useState(true);
  return (
    <div className="sg-stack">
      <section>
        <h3 className="label">Switch · Checkbox</h3>
        <div className="sg-row">
          <Switch checked={on} onChange={setOn} label="Example switch" />
          <Checkbox checked={ck} onChange={setCk} label="Example checkbox" />
        </div>
      </section>
      <section>
        <h3 className="label">Button · variants</h3>
        <div className="sg-row">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
        </div>
        <h3 className="label">Button · sizes (28 / 32 / 36 / 40)</h3>
        <div className="sg-row">
          <Button variant="primary" size="xs">Extra small</Button>
          <Button variant="primary" size="sm">Small</Button>
          <Button variant="primary" size="md">Medium</Button>
          <Button variant="primary" size="lg">Large</Button>
        </div>
        <h3 className="label">Button · states</h3>
        <div className="sg-row">
          <Button variant="primary" disabled>Disabled</Button>
          <Button variant="secondary" disabled>Disabled</Button>
          <Button variant="primary" loading>Loading</Button>
          <Button variant="secondary" loading={loading} onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 1500); }}>
            Click to load
          </Button>
          <Button variant="primary"><Icon name="plus" /> With icon</Button>
        </div>
      </section>

      <section>
        <h3 className="label">IconButton · 32px visual, 40px touch target</h3>
        <div className="sg-row">
          <Tooltip content="Search"><IconButton label="Search"><Icon name="search" /></IconButton></Tooltip>
          <Tooltip content="Pin chat"><IconButton label="Pin chat"><Icon name="pin" /></IconButton></Tooltip>
          <Tooltip content="Archive"><IconButton label="Archive"><Icon name="archive" /></IconButton></Tooltip>
          <Tooltip content="Export"><IconButton label="Export" outline><Icon name="export" /></IconButton></Tooltip>
          <Tooltip content="Pressed / active"><IconButton label="Pinned" aria-pressed="true"><Icon name="pin" /></IconButton></Tooltip>
          <Tooltip content="Delete" side="bottom"><IconButton label="Delete"><Icon name="delete" /></IconButton></Tooltip>
          <IconButton label="Disabled" disabled><Icon name="delete" /></IconButton>
        </div>
      </section>

      <section className="sg-grid-2">
        <div className="sg-stack">
          <h3 className="label">Input · Textarea</h3>
          <Input label="Email" placeholder="you@example.com" hint="We never share your email." />
          <Input label="Password" type="password" defaultValue="hunter2hunter2" />
          <Input label="With error" defaultValue="not-an-email" error="Enter a valid email address." />
          <Input label="Disabled" disabled defaultValue="Read only value" />
          <Textarea label="Message" placeholder="Type a message…" rows={3} />
        </div>
        <div className="sg-stack">
          <div>
            <h3 className="label">Chip · entity types</h3>
            <div className="sg-row">
              {ENTITIES.map(([name]) => <Chip key={name} entity={name}>{name}</Chip>)}
              <Chip>neutral</Chip>
            </div>
          </div>
          <div>
            <h3 className="label">Badge</h3>
            <div className="sg-row">
              <Badge>12</Badge>
              <Badge tone="accent">3 new</Badge>
              <Badge tone="success">online</Badge>
              <Badge tone="warn">80%</Badge>
              <Badge tone="danger">error</Badge>
            </div>
          </div>
          <div>
            <h3 className="label">Kbd</h3>
            <div className="sg-row">
              <span><Kbd>Enter</Kbd> send</span>
              <span><Kbd>Shift</Kbd> + <Kbd>Enter</Kbd> new line</span>
              <span><Kbd>Esc</Kbd></span>
            </div>
          </div>
          <div>
            <h3 className="label">Avatar</h3>
            <div className="sg-row">
              <Avatar name="Priya" size="sm" />
              <Avatar name="Manjeet" size="md" online />
              <Avatar name="Asha" size="lg" />
            </div>
          </div>
          <div>
            <h3 className="label">Divider</h3>
            <Divider />
            <div style={{ height: "var(--space-3)" }} />
            <Divider>or</Divider>
          </div>
        </div>
      </section>
    </div>
  );
}

function BrandSection() {
  const generating = useGenerating();
  const [copied, setCopied] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => () => setGenerating(false), []);
  return (
    <section className="sg-section" id="brand">
      <h2 className="display">Brand</h2>

      <div className="sg-group">
        <h3 className="label">Lockup · full (sidebar header, login) and mark-only (rail, mobile bar, favicon)</h3>
        <div className="sg-brand-row">
          <div className="sg-brand-cell"><Lockup variant="full" /><span className="muted-text">full · 20px</span></div>
          <div className="sg-brand-cell"><Lockup variant="full" size="lg" /><span className="muted-text">full · 28px</span></div>
          <div className="sg-brand-cell"><Lockup variant="mark" /><span className="muted-text">mark-only</span></div>
        </div>
      </div>

      <div className="sg-group">
        <h3 className="label">Mark at 16 / 24 / 32 / 48 / 64 · wordmark alone</h3>
        <div className="sg-brand-row">
          {[16, 24, 32, 48, 64].map((s) => (
            <div className="sg-brand-cell" key={s}><LogoMark size={s} /><span className="muted-text">{s}px</span></div>
          ))}
          <div className="sg-brand-cell" style={{ fontSize: "var(--fs-wordmark)" }}><Wordmark /><span className="muted-text">wordmark</span></div>
        </div>
      </div>

      <div className="sg-group">
        <h3 className="label">Logo motion · generating state (breathing dot), hover (tail wiggle)</h3>
        <div className="sg-row">
          <div className="sg-brand-cell"><Lockup variant="full" live /><span className="muted-text">live logo</span></div>
          <Button size="sm" variant="secondary" aria-pressed={generating} onClick={() => setGenerating(!generating)}>
            {generating ? "Stop generating" : "Simulate generating"}
          </Button>
          <span className="muted-text">dot breathes 1.2s while generating, finishes the breath, then settles</span>
        </div>
      </div>

      <div className="sg-group">
        <h3 className="label">Icon system · Lucide · 16px dense, 18px top bars, stroke 1.5</h3>
        <div className="sg-icons">
          {ICON_NAMES.map((n) => (
            <div className="sg-icon" key={n}>
              <Icon name={n} />
              <code>{n}</code>
            </div>
          ))}
        </div>
        <div className="sg-row">
          <Tooltip content="Copy"><IconButton label="Copy" onClick={() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
            <IconSwap names={["copy", "check"]} active={copied ? "check" : "copy"} />
          </IconButton></Tooltip>
          <Tooltip content="Toggle Sun / Moon"><IconButton label="Toggle sun and moon" onClick={() => setDark((d) => !d)}>
            <IconSwap names={["sun", "moon"]} active={dark ? "moon" : "sun"} />
          </IconButton></Tooltip>
          <IconButton label="Send" variant="primary" size="lg"><Icon name="send" size="bar" /></IconButton>
          <IconButton label="Stop" variant="primary" size="lg"><Icon name="stop" size="bar" /></IconButton>
          <IconButton label="Small" size="sm"><Icon name="more" /></IconButton>
          <span className="muted-text">press = scale .94 · swap = 140ms crossfade + 4px move</span>
        </div>
        <div className="sg-row">
          <AiAvatar name="General Assistant" size={20} />
          <AiAvatar name="Code Helper" size={28} />
          <AiAvatar name="Creative Writer" size={36} />
          <span className="muted-text">AI avatar: filled circle + persona initial</span>
        </div>
      </div>
    </section>
  );
}

function MotionDemo() {
  const [run, setRun] = useState(0);
  return (
    <div className="sg-row" style={{ alignItems: "center" }}>
      <Button size="sm" onClick={() => setRun((n) => n + 1)}>Replay</Button>
      {[0, 1, 2, 3].map((i) => (
        <div key={`${run}-${i}`} className="sg-motion-box" style={{ animationDelay: `calc(var(--stagger) * ${i})` }} />
      ))}
      <span className="muted-text">stagger 50ms · transform + opacity only · off under reduced motion</span>
    </div>
  );
}

export default function Styleguide() {
  const { preference } = useTheme();
  const [compare, setCompare] = useState(false);

  useEffect(() => {
    document.title = "Styleguide · Conversational AI";
  }, []);

  return (
    <div className="sg">
      <header className="sg-header">
        <div>
          <h1 className="display sg-title">Styleguide</h1>
          <p className="muted-text">Temporary page. Tokens and primitives from DESIGN.md, live. Theme: {preference}.</p>
        </div>
        <div className="sg-row">
          <label className="sg-check">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
            Compare light and dark
          </label>
          <ThemeToggle side="bottom" align="end" />
        </div>
      </header>

      <BrandSection />

      <section className="sg-section" id="theme">
        <h2 className="display">Theme</h2>
        <div className="sg-row">
          <ThemeSegmented />
          <ThemeToggle side="bottom" align="start" />
          <span className="muted-text">Light / Dark / System · circular reveal from the clicked control · arrow keys move the selection</span>
        </div>
      </section>

      <section className="sg-section">
        <h2 className="display">Colour</h2>
        <Group title="Surfaces" tokens={SURFACES} />
        <Group title="Lines" tokens={LINES} />
        <Group title="Text" tokens={TEXTS} />
        <Group title="Accent (one only)" tokens={ACCENTS} />
        <Group title="Semantic" tokens={SEMANTIC} />
        <div className="sg-group">
          <h3 className="label">Entity types</h3>
          <div className="sg-swatches">
            {ENTITIES.map(([name, token, hue]) => (
              <div className="sg-swatch" key={token}>
                <div className="sg-swatch__chip" style={{ background: `var(${token})` }} />
                <div className="sg-swatch__meta">
                  <code>{token}</code>
                  <span className="muted-text">{name} · {hue}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sg-section">
        <h2 className="display">Typography</h2>
        <div className="sg-type">
          <p className="display" style={{ fontSize: "var(--fs-40)" }}>Instrument Serif <em>italic</em> display</p>
          <p style={{ fontSize: "var(--fs-28)", letterSpacing: "var(--ls-heading)", fontWeight: 600 }}>Geist 28 for headings</p>
          <p style={{ fontSize: "var(--fs-16)", lineHeight: "var(--lh-chat)", maxWidth: "62ch" }}>
            Chat message body is 16px with a 1.65 line height. The quick brown fox jumps over the lazy dog, and the assistant answers in calm, readable paragraphs that never feel cramped.
          </p>
          <p style={{ fontSize: "var(--fs-14)" }}>UI text is Geist 14px. Buttons, menus, and labels use this size.</p>
          <p className="mono" style={{ fontSize: "var(--fs-13)" }}>Geist Mono · 1,234 / 4,000 tokens · 0123456789</p>
          <p className="label">Uppercase label · 11px · +0.06em</p>
        </div>
        <div className="sg-scale">
          {SIZES.map((s) => (
            <div key={s} className="sg-scale__row">
              <code>--fs-{s}</code>
              <span style={{ fontSize: `var(--fs-${s})`, lineHeight: 1.2 }}>The quick brown fox</span>
            </div>
          ))}
        </div>
      </section>

      <section className="sg-section">
        <h2 className="display">Spacing, radii, elevation, motion</h2>
        <div className="sg-group">
          <h3 className="label">Spacing (4px grid)</h3>
          <div className="sg-spaces">
            {SPACES.map((n) => (
              <div key={n} className="sg-space">
                <code>--space-{n}</code>
                <div className="sg-space__bar" style={{ width: `var(--space-${n})` }} />
              </div>
            ))}
          </div>
        </div>
        <div className="sg-group">
          <h3 className="label">Radii</h3>
          <div className="sg-row">
            {[["sm", "6"], ["md", "10"], ["lg", "14"], ["full", "avatars + dots only"]].map(([n, d]) => (
              <div key={n} className="sg-radius" style={{ borderRadius: `var(--r-${n})` }}>
                <code>--r-{n}</code>
                <span className="muted-text">{d}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="sg-group">
          <h3 className="label">Elevation: hairline border, shadow only for floating layers</h3>
          <div className="sg-row">
            <div className="sg-elev">Surface + border</div>
            <div className="sg-elev sg-elev--pop">--shadow-pop</div>
          </div>
        </div>
        <div className="sg-group">
          <h3 className="label">Motion</h3>
          <MotionDemo />
        </div>
      </section>

      <section className="sg-section">
        <h2 className="display">Primitives</h2>
        {compare ? (
          <div className="sg-compare">
            {["light", "dark"].map((t) => (
              <div key={t} data-theme={t} className="sg-panel">
                <p className="label" style={{ marginBottom: "var(--space-4)" }}>{t}</p>
                <Primitives />
              </div>
            ))}
          </div>
        ) : (
          <Primitives />
        )}
      </section>
    </div>
  );
}
