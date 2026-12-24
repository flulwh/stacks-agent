import { Component, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[Stacks Agent] render error", error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-dvh w-full items-center justify-center p-6">
        <div className="w-full max-w-[480px] rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-[10px] bg-danger-soft text-danger">
              <AlertTriangle size={18} />
            </span>
            <div>
              <h1 className="text-[16px] font-semibold tracking-tight text-fg">界面出现异常</h1>
              <p className="text-[12px] text-fg-muted">你的会话与文件已保存在本地，不会丢失。</p>
            </div>
          </div>
          <pre className="mt-4 max-h-40 overflow-auto rounded-lg bg-canvas p-3 font-mono text-[11px] leading-5 text-fg-muted">
            {this.state.error.message}
          </pre>
          <div className="mt-4 flex gap-2">
            <button
              onClick={() => this.setState({ error: null })}
              className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-[10px] bg-fg px-4 text-[13px] font-medium text-inverse-fg hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
            >
              <RotateCcw size={14} /> 重试渲染
            </button>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex min-h-10 flex-1 items-center justify-center rounded-[10px] border border-border bg-surface px-4 text-[13px] font-medium text-fg hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
            >
              重新加载
            </button>
          </div>
        </div>
      </div>
    );
  }
}
