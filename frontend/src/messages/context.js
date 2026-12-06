import { createContext } from "react";

// streaming: the message this block belongs to is still arriving.  fresh: it was just streamed here (do not collapse code under the reader).
export const MessageContext = createContext({ streaming: false, fresh: false });
