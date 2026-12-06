import { useEffect, useRef, useState } from "react";
import { Button, Icon, IconButton } from "../ui";
import { useFocusTrap } from "../shell/hooks.js";

const VIEW = 240; // the circular preview, in CSS px
const OUT = 256; // saved image: 256 x 256 JPEG

// Choose where the photo sits inside a circle (drag, arrow keys, zoom slider), see the result live, then save a 256px JPEG.
export default function AvatarCropper({ file, onCancel, onSave }) {
  const root = useRef(null);
  const [bmp, setBmp] = useState(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef(null);
  useFocusTrap(root, true, onCancel);

  useEffect(() => {
    let alive = true;
    createImageBitmap(file, { imageOrientation: "from-image" })
      .then((b) => alive && setBmp(b))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [file]);

  const base = bmp ? Math.max(VIEW / bmp.width, VIEW / bmp.height) : 1;
  const scale = base * zoom;
  // keep the circle fully covered by the image
  const clamp = (o, z = zoom) => {
    if (!bmp) return o;
    const s = base * z;
    const mx = Math.max(0, (bmp.width * s - VIEW) / 2);
    const my = Math.max(0, (bmp.height * s - VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
  };
  const changeZoom = (z) => {
    setZoom(z);
    setOff((o) => clamp(o, z));
  };

  const onPointerDown = (e) => {
    drag.current = { x: e.clientX, y: e.clientY, o: off };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (d) setOff(clamp({ x: d.o.x + e.clientX - d.x, y: d.o.y + e.clientY - d.y }));
  };
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 20 : 6;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    setOff((o) => clamp({ x: o.x + d[0], y: o.y + d[1] }));
  };

  const save = async () => {
    if (!bmp) return;
    setSaving(true);
    const c = document.createElement("canvas");
    c.width = c.height = OUT;
    const sw = VIEW / scale;
    const cx = bmp.width / 2 - off.x / scale;
    const cy = bmp.height / 2 - off.y / scale;
    c.getContext("2d").drawImage(bmp, cx - sw / 2, cy - sw / 2, sw, sw, 0, 0, OUT, OUT);
    try {
      await onSave(c.toDataURL("image/jpeg", 0.86));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sp-crop" role="dialog" aria-modal="true" aria-labelledby="crop-title" ref={root} tabIndex={-1}>
      <div className="sp-crop__panel">
        <div className="sp-crop__head">
          <h3 id="crop-title" className="display">Crop your photo</h3>
          <IconButton label="Cancel" onClick={onCancel}>
            <Icon name="close" />
          </IconButton>
        </div>
        {failed ? (
          <p className="sp-hint" role="alert">That file could not be read as an image. Try a JPEG, PNG or WebP.</p>
        ) : (
          <>
            <div
              className="sp-crop__view"
              tabIndex={0}
              role="application"
              aria-label="Photo position. Drag, or use the arrow keys, to move the photo inside the circle."
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              onKeyDown={onKeyDown}
            >
              {bmp && (
                <canvas
                  className="sp-crop__img"
                  ref={(el) => {
                    if (el && (el.width !== bmp.width || el.height !== bmp.height)) {
                      el.width = bmp.width;
                      el.height = bmp.height;
                      el.getContext("2d").drawImage(bmp, 0, 0);
                    }
                  }}
                  style={{ width: bmp.width, height: bmp.height, transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px) scale(${scale})` }}
                />
              )}
            </div>
            <label className="sp-crop__zoom">
              <span>Zoom</span>
              <input type="range" min="1" max="3" step="0.01" value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} aria-label="Zoom" />
            </label>
          </>
        )}
        <div className="sp-crop__actions">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={!bmp || failed}>Save photo</Button>
        </div>
      </div>
    </div>
  );
}
