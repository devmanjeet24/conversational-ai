import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { sizeText } from "../composer/useAttachments.js";
import { timeAgo } from "../memory/helpers.js";
import { Button, Icon, IconButton } from "../ui";
import "./knowledge.css";

const POLL_MS = 1500; // how often the list is refreshed while a document is still being read

// Native <dialog>: focus trap, Esc and the inert page come from the browser.
// Upload documents, see whether each one is ready, delete them. The assistant searches the ready ones when you ask about them.
export default function KnowledgeDialog({ open, onClose }) {
  const ref = useRef(null);
  const input = useRef(null);
  const [data, setData] = useState(null); // { documents, max_documents, max_file_mb, available } once loaded
  const [loadError, setLoadError] = useState("");
  const [sending, setSending] = useState([]); // names being uploaded right now
  const [problems, setProblems] = useState([]); // upload errors, one line each
  const [confirmId, setConfirmId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const load = useCallback(async () => {
    try {
      setData(await api.documents());
      setLoadError("");
    } catch (e) {
      setLoadError(e.message || "The list could not be loaded.");
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  // While anything is still being read, look again every moment; stop as soon as all are finished or the dialog closes
  const reading = !!data?.documents?.some((d) => d.status === "processing");
  useEffect(() => {
    if (!open || !reading) return undefined;
    const t = setTimeout(load, POLL_MS);
    return () => clearTimeout(t);
  }, [open, reading, data, load]);

  const upload = async (fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    setProblems([]);
    const bad = [];
    for (const file of files) {
      setSending((s) => [...s, file.name]);
      try {
        const doc = await api.uploadDocument(file); // answers at once with "processing"; reading happens on the server
        setData((d) => (d ? { ...d, documents: [doc, ...d.documents.filter((x) => x.id !== doc.id)] } : d));
      } catch (e) {
        bad.push(`${file.name}: ${e.message}`);
      } finally {
        setSending((s) => s.filter((n, i) => i !== s.indexOf(file.name)));
      }
    }
    setProblems(bad);
    load();
  };

  const remove = async (doc) => {
    setBusyId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      setData((d) => (d ? { ...d, documents: d.documents.filter((x) => x.id !== doc.id) } : d));
    } catch (e) {
      if (e.status === 404) setData((d) => (d ? { ...d, documents: d.documents.filter((x) => x.id !== doc.id) } : d)); // already gone
      else setProblems([`${doc.filename}: ${e.message}`]);
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  };

  // A document whose text was already read: only the indexing is done again, the file is not needed
  const retry = async (doc) => {
    setBusyId(doc.id);
    setProblems([]);
    try {
      const fresh = await api.retryDocument(doc.id);
      setData((d) => (d ? { ...d, documents: d.documents.map((x) => (x.id === doc.id ? fresh : x)) } : d));
    } catch (e) {
      setProblems([`${doc.filename}: ${e.message}`]);
      load();
    } finally {
      setBusyId(null);
    }
  };

  const docs = data?.documents || [];
  const full = data ? docs.length >= data.max_documents : false;
  const off = data && data.available === false;
  const canUpload = !!data && !off && !full;

  return (
    <dialog ref={ref} className="ui-dialog kb" aria-labelledby="kb-title" onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="kb__head">
        <h2 id="kb-title" className="display kb__title">Knowledge base</h2>
        <IconButton label="Close knowledge base" onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </div>

      <p className="kb__intro">
        Upload your documents and the assistant will search them when you ask about them, then show which file it used.
        {data && !off && <> PDF or text files, up to {data.max_file_mb} MB each, up to {data.max_documents} documents.</>}
      </p>
      <p className="kb__privacy">Your files are cut into pieces and sent to Google to be indexed. The text stays here until you delete the document, also when indexing failed. Only you can see it.</p>

      {off ? (
        <p className="kb__notice" role="status">The knowledge base is not available on this server.</p>
      ) : (
        <div
          className="kb__drop"
          data-drag={drag || undefined}
          data-disabled={!canUpload || undefined}
          onDragOver={(e) => { if (canUpload) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (canUpload) upload(e.dataTransfer.files); }}
        >
          <Icon name="paperclip" size={18} />
          <span>{full ? `You have ${data.max_documents} documents. Delete one to add another.` : "Drop files here, or"}</span>
          <Button size="sm" disabled={!canUpload} onClick={() => input.current?.click()}>Choose files</Button>
          <input
            ref={input}
            type="file"
            multiple
            className="sr-only"
            aria-label="Choose documents to upload"
            tabIndex={-1}
            onChange={(e) => { upload(e.target.files); e.target.value = ""; }}
          />
        </div>
      )}

      {sending.length > 0 && <p className="kb__sending" role="status">Uploading {sending.join(", ")}…</p>}
      {problems.length > 0 && (
        <ul className="kb__problems" role="alert">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      {loadError && (
        <div className="kb__notice" role="alert">
          {loadError} <Button size="xs" variant="ghost" onClick={load}>Try again</Button>
        </div>
      )}
      {!data && !loadError && <p className="kb__notice" role="status">Loading…</p>}

      {data && !off && (
        <>
          <h3 className="label kb__count">Your documents ({docs.length} of {data.max_documents})</h3>
          {docs.length === 0 ? (
            <p className="kb__empty">No documents yet. Upload a resume, notes or a report, then ask about it in any chat.</p>
          ) : (
            <ul className="kb__list" aria-label="Your documents">
              {docs.map((d) => (
                <li className="kb__row" key={d.id} data-status={d.status}>
                  <Icon name="fileText" size={18} className="kb__icon" />
                  <div className="kb__main">
                    <span className="kb__name" title={d.filename}>{d.filename}</span>
                    <span className="kb__meta">
                      {sizeText(d.size_bytes)}
                      {d.status === "ready" && ` · ${d.chunk_count} piece${d.chunk_count === 1 ? "" : "s"}`}
                      {` · ${timeAgo(d.created_at)}`}
                    </span>
                    {d.status === "failed" && d.error && <span className="kb__error">{d.error}</span>}
                  </div>
                  <span className="kb__chip" role="status" data-status={d.status}>
                    {d.status === "processing" ? "Reading…" : d.status === "ready" ? "Ready" : "Failed"}
                  </span>
                  {confirmId === d.id ? (
                    <span className="kb__confirm">
                      <Button size="xs" variant="danger" loading={busyId === d.id} onClick={() => remove(d)} aria-label={`Confirm delete ${d.filename}`}>Delete</Button>
                      <Button size="xs" variant="ghost" onClick={() => setConfirmId(null)}>Cancel</Button>
                    </span>
                  ) : (
                    <span className="kb__confirm">
                      {d.can_retry && (
                        <Button size="xs" loading={busyId === d.id} onClick={() => retry(d)} aria-label={`Retry ${d.filename}`}>Retry</Button>
                      )}
                      <IconButton size="sm" label={`Delete ${d.filename}`} onClick={() => setConfirmId(d.id)}>
                        <Icon name="delete" />
                      </IconButton>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </dialog>
  );
}
