import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui";
import { useToast } from "../toast/ToastProvider.jsx";

// Watches the browser's online / offline events. Offline: a banner slides down from the top (200ms) and stays until the
// connection is back; both changes also raise a toast. <html data-offline> lets other layers (mobile toasts) make room.
export default function NetworkStatus() {
  const { toast } = useToast();
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [shown, setShown] = useState(false); // mounted, so the exit can play
  const prev = useRef(online); // the state we last reacted to, so a toast shows only when it really changes
  const offlineToast = useRef(0);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-offline", !online);
    if (!online) setShown(true);
    else {
      const id = setTimeout(() => setShown(false), 220);
      if (!prev.current) {
        toast.dismiss(offlineToast.current);
        toast.success("Back online", { duration: 3000 });
      }
      prev.current = true;
      return () => clearTimeout(id);
    }
    if (prev.current) {
      prev.current = false;
      offlineToast.current = toast.info("You are offline", { description: "Messages will not send until the connection returns." });
    }
    return undefined;
  }, [online, toast]);

  if (!shown) return null;
  return (
    <div className="offline" role="status" data-open={!online || undefined}>
      <Icon name="wifiOff" size={16} />
      <span>You are offline. Reconnecting when the network returns.</span>
    </div>
  );
}
