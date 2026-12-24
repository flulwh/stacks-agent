import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { SessionRail } from "./components/SessionRail";
import { RunCanvas, SUGGESTIONS } from "./components/RunCanvas";
import { Inspector } from "./components/Inspector";
import { CommandPalette } from "./components/CommandPalette";
import { PlanReview } from "./components/PlanReview";
import { TemplatesDialog } from "./components/TemplatesDialog";
import { ReleaseNotesDialog } from "./components/ReleaseNotesDialog";
import { ModelSettingsDialog } from "./components/ModelSettingsDialog";
import { AlertBanner } from "./components/ui/alert-banner";
import type { Bootstrap, RunPlan, Settings, TraceEvent } from "./types";

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [activeSessionId, setActiveSessionId] = useState("");
  const [viewRunId, setViewRunId] = useState("");
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [draft, setDraft] = useState("");
  const [context, setContext] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("stacks-context") || "[]"); } catch { return []; }
  });
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState("README.md");
  const [fileContent, setFileContent] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [tab, setTab] = useState("run");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [review, setReview] = useState<{ prompt: string; plan: RunPlan } | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [dark, setDark] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem("stacks-theme") === "dark");
  const [medium, setMedium] = useState(() => typeof window === "undefined" || window.innerWidth >= 840);
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 840);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const streamClose = useRef<(() => void) | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const contextRef = useRef(context);
  contextRef.current = context;
  const sessionRef = useRef(activeSessionId);
  sessionRef.current = activeSessionId;

  const refresh = useCallback(async () => {
    try {
      const b = await api.bootstrap();
      setBoot(b);
      return b;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    try { localStorage.setItem("stacks-context", JSON.stringify(context)); } catch { /* ignore */ }
  }, [context]);

  const openFile = useCallback(async (path: string) => {
    setSelectedFile(path);
    setFileLoading(true);
    try { const r = await api.file(path); setFileContent(r.content); } catch { setFileContent("// 无法读取文件"); }
    finally { setFileLoading(false); }
  }, []);

  const openInDrawer = useCallback((path: string) => {
    void openFile(path);
    setDrawerOpen(true);
  }, [openFile]);

  useEffect(() => {
    void refresh().then((b) => {
      if (!b) return;
      const first = b.sessions[0];
      if (first) {
        setActiveSessionId(first.id);
        const last = first.runs[first.runs.length - 1];
        if (last) { setViewRunId(last.id); setEvents(last.events); }
      }
      void openFile("README.md");
    });
    return () => streamClose.current?.();
  }, [refresh, openFile]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("stacks-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    const onResize = () => {
      const next = window.innerWidth >= 840;
      setMedium(next);
      if (!next) setSidebarOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const activeSession = useMemo(() => boot?.sessions.find((s) => s.id === activeSessionId), [boot, activeSessionId]);
  const metrics = boot?.metrics || { totalRuns: 0, totalTokens: 0, totalCost: 0, avgLatency: 0, successRate: 0, approvals: 0, subRuns: 0, artifacts: 0, memoryCount: 0, byTool: [], daily: { labels: [], values: [], costs: [], tokens: [] } };
  const approvals = boot?.approvals || [];
  const memory = boot?.memory || [];

  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
    streamClose.current?.();
    streamClose.current = null;
    const s = boot?.sessions.find((x) => x.id === id);
    const last = s?.runs[s.runs.length - 1];
    setViewRunId(last?.id || "");
    setEvents(last?.events || []);
    setSending(false);
    setTab("run");
    if (window.innerWidth < 840) setSidebarOpen(false);
  }, [boot]);

  const createSession = useCallback(async () => {
    const s = await api.createSession();
    await refresh();
    setActiveSessionId(s.id);
    setViewRunId("");
    setEvents([]);
    setDraft("");
    setTab("run");
    if (window.innerWidth < 840) setSidebarOpen(false);
  }, [refresh]);

  const deleteSession = useCallback(async (id: string) => {
    await api.deleteSession(id);
    const b = await refresh();
    if (b) {
      const next = b.sessions[0];
      setActiveSessionId(next?.id || "");
      const last = next?.runs[next.runs.length - 1];
      setViewRunId(last?.id || "");
      setEvents(last?.events || []);
    }
  }, [refresh]);

  const renameSession = useCallback(async (id: string, title: string) => {
    if (!title.trim()) return;
    const s = await api.renameSession(id, title.trim());
    setBoot((b) => b ? { ...b, sessions: b.sessions.map((x) => x.id === id ? s : x) } : b);
  }, []);

  const submit = useCallback(async (override?: string, planPayload?: { plan: RunPlan; skipSteps: string[] }) => {
    const prompt = (override ?? draftRef.current).trim();
    if (!prompt || sending) return;
    setError("");
    try {
      let sid = sessionRef.current;
      if (!sid) {
        const s = await api.createSession();
        sid = s.id;
      }
      const { run } = await api.startRun(sid, prompt, { ...(planPayload || {}), context: contextRef.current });
      setActiveSessionId(sid);
      setViewRunId(run.id);
      setEvents(run.events);
      setDraft("");
      setTab("run");
      setSending(true);
      streamClose.current?.();
      streamClose.current = api.stream(run.id, (ev) => {
        setEvents((prev) => prev.some((x) => x.id === ev.id) ? prev : [...prev, ev]);
        if (ev.type === "run.done" || ev.type === "run.failed" || ev.type === "run.canceled") {
          setSending(false);
          void refresh();
        }
        if (ev.type === "checkpoint.created") void refresh();
        if (ev.type === "tool.result" && ev.data) {
          const art = (ev.data as { artifactPath?: string }).artifactPath;
          if (art) void openFile(art).then(() => refresh());
        }
      });
    } catch (e) {
      setError((e as Error).message);
      setSending(false);
    }
  }, [sending, refresh, openFile]);

  const onRestoreCheckpoint = useCallback(async (stepId: string) => {
    if (!viewRunId || !stepId) return;
    try {
      await api.restoreCheckpoint(viewRunId, stepId);
      const r = await api.session(activeSessionId);
      setBoot((b) => b ? { ...b, sessions: b.sessions.map((s) => s.id === r.id ? r : s) } : b);
      void openFile(selectedFile);
    } catch (e) { setError((e as Error).message); }
  }, [viewRunId, activeSessionId, selectedFile, openFile]);

  const onBranch = useCallback(async (stepId: string) => {
    if (!viewRunId || !stepId) return;
    try {
      const r = await api.branchRun(viewRunId, stepId);
      setViewRunId(r.run.id);
      setEvents(r.run.events);
      setSending(true);
      streamClose.current?.();
      streamClose.current = api.stream(r.run.id, (ev) => {
        setEvents((prev) => prev.some((x) => x.id === ev.id) ? prev : [...prev, ev]);
        if (ev.type === "run.done" || ev.type === "run.failed" || ev.type === "run.canceled") { setSending(false); void refresh(); }
      });
    } catch (e) { setError((e as Error).message); }
  }, [viewRunId, refresh]);

  const onExportTrace = useCallback(async () => {
    if (!viewRunId) return;
    const text = await api.traceJsonl(viewRunId);
    const blob = new Blob([text], { type: "application/x-ndjson" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = viewRunId + ".jsonl"; a.click();
    URL.revokeObjectURL(url);
  }, [viewRunId]);

  const openReview = useCallback(async (promptOverride?: string) => {
    const prompt = (promptOverride ?? draftRef.current).trim();
    if (!prompt) { setDraft("分析 data/sales.csv 并生成报告"); return; }
    setReviewLoading(true);
    setError("");
    try {
      const r = await api.previewPlan(prompt, undefined, contextRef.current);
      setReview({ prompt, plan: r.plan });
    } catch (e) {
      setError((e as Error).message);
    } finally { setReviewLoading(false); }
  }, []);

  const onApprove = useCallback(async (scope: "once" | "always") => {
    if (viewRunId) await api.approve(viewRunId, scope);
  }, [viewRunId]);
  const onDeny = useCallback(async () => {
    if (viewRunId) await api.approve(viewRunId, "denied");
  }, [viewRunId]);
  const onCancel = useCallback(async () => {
    if (viewRunId) await api.cancel(viewRunId);
  }, [viewRunId]);
  const onSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = await api.settings(patch);
    setBoot((b) => b ? { ...b, settings: next } : b);
  }, []);
  const onAddMemory = useCallback(async (key: string, value: string, tags: string[]) => {
    setMemoryLoading(true);
    try {
      const entry = await api.addMemory(key, value, tags);
      setBoot((b) => b ? { ...b, memory: [entry, ...b.memory] } : b);
    } finally { setMemoryLoading(false); }
  }, []);
  const onDeleteMemory = useCallback(async (id: string) => {
    await api.deleteMemory(id);
    setBoot((b) => b ? { ...b, memory: b.memory.filter((m) => m.id !== id) } : b);
  }, []);

  const onPaletteAction = useCallback((action: string) => {
    if (action === "action:new") void createSession();
    else if (action === "action:plan") void openReview();
    else if (action === "action:workspace") setDrawerOpen(true);
    else if (action === "action:metrics") setTab("metrics");
    else if (action === "action:trace") setTab("trace");
    else if (action === "action:theme") setDark((v) => !v);
    else if (action === "action:changelog") setReleaseOpen(true);
    else if (action === "action:models") setModelOpen(true);
  }, [createSession, openReview]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); return; }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === "Enter") { e.preventDefault(); void openReview(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !review) { e.preventDefault(); void submit(); }
      if (e.key === "Escape") {
        if (paletteOpen) setPaletteOpen(false);
        else if (review) setReview(null);
        else if (drawerOpen) setDrawerOpen(false);
        else setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit, openReview, review, paletteOpen, drawerOpen]);

  const tokens = useMemo(() => events.reduce((s, e) => s + (e.tokens || 0), 0), [events]);
  const rail = boot && <SessionRail sessions={boot.sessions} activeId={activeSessionId} settings={boot.settings}
    dark={dark} onSelect={selectSession} onCreate={createSession} onDelete={deleteSession}
    onRename={renameSession} onPalette={() => setPaletteOpen(true)}
    onQuick={(p) => { setDraft(p); setTab("run"); setSidebarOpen(false); }} onTheme={setDark} onSettings={onSettings}
    onOpenModels={() => setModelOpen(true)}
    onClose={() => setSidebarOpen(false)} />;
  const inspector = boot && <Inspector workspace={boot.workspace} selectedFile={selectedFile} fileContent={fileContent}
    fileLoading={fileLoading} onSelectFile={openFile} settings={boot.settings} onSettings={onSettings} tools={boot.tools}
    tokens={tokens} memory={memory} approvals={approvals} onAddMemory={onAddMemory} onDeleteMemory={onDeleteMemory}
    onClose={() => setDrawerOpen(false)} />;

  return (
    <div className="app-shell flex h-dvh w-full overflow-hidden text-fg">
      {medium && sidebarOpen && rail}
      {!medium && sidebarOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div className="absolute inset-0 bg-[var(--scrim)]" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 h-full shadow-[var(--shadow-overlay)]">{rail}</div>
        </div>
      )}
      {boot ? (
        <RunCanvas session={activeSession} events={events} settings={boot.settings} metrics={metrics}
          draft={draft} sending={sending} onDraft={setDraft} onSubmit={submit} onCancel={onCancel}
          onApprove={onApprove} onDeny={onDeny} approvals={approvals} context={context} onContext={setContext}
          onReview={() => void openReview()} onOpenFile={openInDrawer}
          onToggleSidebar={() => setSidebarOpen((v) => !v)} onToggleDrawer={() => setDrawerOpen((v) => !v)}
          onRestoreCheckpoint={onRestoreCheckpoint} onBranch={onBranch} onExportTrace={onExportTrace}
          onOpenTemplates={() => setTemplatesOpen(true)}
          drawerOpen={drawerOpen} tab={tab} onTab={setTab} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[13px] text-fg-muted">
          {error ? <AlertBanner variant="danger" title="无法连接运行时">{error}</AlertBanner> : (
            <>
              <span className="brand-spark inline-flex size-9 items-center justify-center rounded-[10px]">
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden>
                  <path d="M3 5.5L8 2.5l5 3-5 3-5-3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
                  <path d="M3 8.5l5 3 5-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  <path d="M3 11.5l5 3 5-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </span>
              <span>正在加载 Stacks Agent…</span>
            </>
          )}
        </div>
      )}
      {boot && drawerOpen && (
        <div className="fixed inset-0 z-30 flex justify-end">
          <div className="absolute inset-0 bg-[var(--scrim)]" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 h-full shadow-[var(--shadow-overlay)]">{inspector}</div>
        </div>
      )}
      {boot && (
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} sessions={boot.sessions}
          suggestions={SUGGESTIONS} onSelectSession={selectSession}
          onQuick={(p) => { setDraft(p); setTab("run"); setPaletteOpen(false); }}
          onAction={(a) => { onPaletteAction(a); setPaletteOpen(false); }} />
      )}
      {boot && releaseOpen && <ReleaseNotesDialog onClose={() => setReleaseOpen(false)} />}
      {boot && modelOpen && <ModelSettingsDialog settings={boot.settings} onSettings={onSettings} onClose={() => setModelOpen(false)} />}
      {boot && templatesOpen && <TemplatesDialog templates={boot.templates || []} onClose={() => setTemplatesOpen(false)} onPick={(p) => { setDraft(p); setTab("run"); setSidebarOpen(false); }} />}
      {boot && (review || reviewLoading) && (
        <PlanReview key={review ? review.prompt + "|" + review.plan.steps.map((s) => s.id).join(",") : "loading"}
          prompt={review?.prompt || ""} plan={review?.plan || { summary: "", intent: "规划中", steps: [], estimatedTokens: 0, estimatedCost: 0, estimatedSeconds: 0 }}
          loading={reviewLoading}
          onCancel={() => setReview(null)}
          onRegenerate={() => review && void openReview(review.prompt)}
          onConfirm={(skipSteps, plan) => {
            if (!review) return;
            setReview(null);
            void submit(review.prompt, { plan, skipSteps });
          }} />
      )}
    </div>
  );
}