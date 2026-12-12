import PreviewPanel from "./PreviewPanel.jsx";

// The right-hand half of the login screens: a quiet textured panel with the product preview.
export default function LoginAside() {
  return (
    <aside className="login__preview">
      <svg className="login__noise" aria-hidden="true" focusable="false">
        <filter id="login-noise" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#login-noise)" />
      </svg>
      <PreviewPanel />
    </aside>
  );
}
