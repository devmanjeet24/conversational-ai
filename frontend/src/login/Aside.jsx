import PreviewPanel from "./PreviewPanel.jsx";

// The right-hand half of the login screens: soft colour orbs, a dotted grid, grain, and the live preview
// (constellation + glass card). Decorative. No hard divider: the left edge fades into the page.
export default function LoginAside() {
  return (
    <aside className="login__preview">
      <span className="login__orb login__orb--1" aria-hidden="true" />
      <span className="login__orb login__orb--2" aria-hidden="true" />
      <span className="login__orb login__orb--3" aria-hidden="true" />
      <span className="login__grid" aria-hidden="true" />
      <PreviewPanel />
      <svg className="login__noise" aria-hidden="true" focusable="false">
        <filter id="login-noise" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#login-noise)" />
      </svg>
    </aside>
  );
}
