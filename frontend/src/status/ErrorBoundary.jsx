import { Component } from "react";
import { Button } from "../ui";
import StatusPage from "./StatusPage.jsx";

// Catches a render error anywhere below it and shows a page instead of a blank screen.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Unhandled UI error", error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <StatusPage
        code="Error"
        title="Something went wrong."
        actions={
          <>
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload
            </Button>
            <Button variant="secondary" onClick={() => window.location.assign("/")}>
              Back to chats
            </Button>
          </>
        }
      >
        The page hit an unexpected problem. Reloading usually fixes it, and nothing you saved is lost.
      </StatusPage>
    );
  }
}
