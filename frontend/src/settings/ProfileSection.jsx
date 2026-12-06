import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth.jsx";
import { Avatar, Badge, Button } from "../ui";
import { useToast } from "../toast/ToastProvider.jsx";
import AvatarCropper from "./AvatarCropper.jsx";
import { Row, Section, useSaved } from "./parts.jsx";

const MAX_BYTES = 8 * 1024 * 1024;

export default function ProfileSection() {
  const { user, updateUser } = useAuth();
  const { toast } = useToast();
  const fileInput = useRef(null);
  const [file, setFile] = useState(null);
  const [name, setName] = useState(user.name || "");
  const [saved, flash] = useSaved();
  const [nameError, setNameError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastSaved = useRef(user.name || "");
  const timer = useRef(0);
  const uploaded = !!user.avatar_url && user.avatar_url.startsWith("data:");

  // Autosave: 700ms after the last keystroke, and on blur. Empty names are not saved.
  const save = async (value) => {
    const v = value.trim();
    if (v === lastSaved.current) return;
    if (!v) return setNameError("Name cannot be empty.");
    setNameError("");
    try {
      const u = await api.updateProfile(v);
      lastSaved.current = u.name;
      updateUser(u);
      flash();
    } catch (e) {
      toast.error("Could not save your name", { description: e.message });
    }
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const onName = (e) => {
    const v = e.target.value;
    setName(v);
    setNameError("");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(v), 700);
  };

  const pick = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast.error("That is not an image", { description: "Choose a JPEG, PNG or WebP photo." });
    if (f.size > MAX_BYTES) return toast.error("That photo is too large", { description: "Choose one under 8 MB." });
    setFile(f);
  };

  const savePhoto = async (dataUrl) => {
    try {
      updateUser(await api.setAvatar(dataUrl));
      setFile(null);
      toast.success("Photo updated");
    } catch (e) {
      toast.error("Could not save the photo", { description: e.message });
    }
  };
  const removePhoto = async () => {
    setBusy(true);
    try {
      updateUser(await api.clearAvatar());
      toast.success("Photo removed");
    } catch (e) {
      toast.error("Could not remove the photo", { description: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Profile">
      <Row label="Photo" hint="Shown in the sidebar. JPEG, PNG or WebP.">
        <div className="sp-photo">
          <Avatar src={user.avatar_url} name={user.name || user.email} size="lg" className="sp-photo__img" />
          <div className="sp-photo__btns">
            <Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()}>Change photo</Button>
            {uploaded && (
              <Button size="sm" variant="ghost" onClick={removePhoto} loading={busy}>Remove</Button>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} onChange={pick} aria-label="Choose a photo" />
        </div>
      </Row>
      <Row id="sp-name" label="Display name" hint="Used in the greeting. Saves as you type." saved={saved}>
        <input
          id="sp-name"
          className="ui-sp-input"
          value={name}
          maxLength={150}
          autoComplete="name"
          aria-invalid={nameError ? "true" : undefined}
          aria-describedby={nameError ? "sp-name-err" : "sp-name-h"}
          onChange={onName}
          onBlur={(e) => {
            clearTimeout(timer.current);
            save(e.target.value);
          }}
        />
        {nameError && <p className="sp-error" id="sp-name-err" role="alert">{nameError}</p>}
      </Row>
      <Row id="sp-email" label="Email" hint="Your sign-in address. It cannot be changed here.">
        <div className="sp-email">
          <input id="sp-email" className="ui-sp-input" value={user.email} readOnly aria-readonly="true" />
          {user.has_google && <Badge>Signed in with Google</Badge>}
        </div>
      </Row>
      {file && <AvatarCropper file={file} onCancel={() => setFile(null)} onSave={savePhoto} />}
    </Section>
  );
}
