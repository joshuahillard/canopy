import { Component, type ReactNode } from 'react';

/** Keeps Home up when a chart chunk fails to load, for example after a redeploy replaced the old build. */
export class ChartBoundary extends Component<{ children: ReactNode; height?: number }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="hm-empty dg-pending" style={{ minHeight: this.props.height }}>
        This chart could not load. <button type="button" className="dg-link" onClick={() => location.reload()}>Reload the page</button>
      </p>
    );
  }
}
