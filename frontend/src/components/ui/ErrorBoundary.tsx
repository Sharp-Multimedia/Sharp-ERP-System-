import { Component, type ErrorInfo, type ReactNode } from "react";

import i18n from "@/i18n";

/**
 * Stops one broken screen from blanking the whole app: shows the error and a retry button instead.
 * `resetKey` (e.g. the route path) clears the error when the user navigates elsewhere.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Screen crashed:", error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: unknown }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="m-4 rounded-lg border border-danger-700/20 bg-danger-50 p-4 text-[13px]">
        <p className="font-semibold text-danger-700">{i18n.t("errors.screenCrashed")}</p>
        <p className="mt-1 font-mono text-xs break-words text-ink">{this.state.error.message}</p>
        <button type="button" className="mt-3 font-semibold text-brand-700 hover:underline" onClick={() => this.setState({ error: null })}>
          {i18n.t("common.retry")}
        </button>
      </div>
    );
  }
}
