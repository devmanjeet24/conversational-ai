import { LogoMark } from "../brand/Logo.jsx";
import { Button } from "../ui";

// Full-page message used by the 404 page and the error boundary. Same language as the login screen: calm, serif title, one action.
export default function StatusPage({ code, title, children, actions }) {
  return (
    <main className="status-page" id="main">
      <div className="status-page__col">
        <LogoMark size={32} />
        <p className="label status-page__code">{code}</p>
        <h1 className="display status-page__title">{title}</h1>
        <p className="status-page__text muted">{children}</p>
        <div className="status-page__actions">{actions}</div>
      </div>
    </main>
  );
}

export function NotFound() {
  return (
    <StatusPage
      code="404"
      title="This page does not exist."
      actions={
        <Button variant="primary" onClick={() => window.location.assign("/")}>
          Back to chats
        </Button>
      }
    >
      The link may be old or mistyped. Your chats are safe.
    </StatusPage>
  );
}
