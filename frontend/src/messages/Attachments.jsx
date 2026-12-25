import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../ui";
import { sizeText } from "../composer/useAttachments.js";

// An image sent with a message. It is fetched with the login (an <img> cannot send it) and shown small; a click opens it full size.
function ImageThumb({ item }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let made = "";
    api
      .attachmentBlob(item.id)
      .then((blob) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [item.id]);
  if (failed) return <FileChip item={item} />;
  return url ? (
    <a className="m-att m-att--image" href={url} target="_blank" rel="noreferrer" aria-label={`Open ${item.filename}`}>
      <img src={url} alt={item.filename} />
    </a>
  ) : (
    <span className="m-att m-att--image m-att--wait" role="img" aria-label={`Loading ${item.filename}`} />
  );
}

function FileChip({ item }) {
  return (
    <span className="m-att m-att--file">
      <Icon name={item.kind === "image" ? "file" : "fileText"} size={16} />
      <span className="m-att__text">
        <span className="m-att__name">{item.filename}</span>
        <span className="m-att__meta">
          {sizeText(item.size_bytes)}
          {item.truncated ? ", only the first part was read" : ""}
        </span>
      </span>
    </span>
  );
}

// The files and images that went with a sent message
export default function Attachments({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="m-atts" aria-label="Attached files">
      {items.map((a) => (
        <li key={a.id}>{a.kind === "image" ? <ImageThumb item={a} /> : <FileChip item={a} />}</li>
      ))}
    </ul>
  );
}
