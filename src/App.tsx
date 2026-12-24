import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { api } from "./api";
import { SessionRail } from "./components/SessionRail";
import { RunCanvas } from "./components/RunCanvas";
import { SUGGESTIONS } from "./lib/suggestions";
import { Inspector } from "./components/Inspector";
import { CommandPalette } from "./components/CommandPalette";
import { PlanReview } from "./components/PlanReview";
import { TemplatesDialog } from "./components/TemplatesDialog";
import { ReleaseNotesDialog } from "./components/ReleaseNotesDialog";
import { ModelSettingsDialog } from "./components/ModelSettingsDialog";
import { AlertBanner } from "./components/ui/alert-banner";
import { ToastProvider, useToast } from "./components/Toast";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ApprovalCenter } from "./components/ApprovalCenter";
import { SettingsPanel } from "./components/SettingsPanel";
import type { Bootstrap, RunPlan, Settings, TraceEvent } from "./types";

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <AppShell />
        </ToastProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

function AppShell() {
  const toast = useToast();
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [activeSessionId, setActiveSessionId] = useState("");
  const [viewRunId, setViewRunId] = useState("");
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [draft, setDraft] = useState(() => {
    try { return localStorage.getItem("stacks-draft") || ""; } catch { return ""; }
  });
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
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState("files");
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

  useEffect(() => {
    try {
      if (draft.trim()) localStorage.setItem("stacks-draft", draft);
      else localStorage.removeItem("stacks-draft");
    } catch { /* ignore */ }
  }, [draft]);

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
  }, [refresh, openFile, toast]);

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

  const selectRun = useCallback((sessionId: string, runId: string) => {
    const s = boot?.sessions.find((x) => x.id === sessionId);
    const r = s?.runs.find((x) => x.id === runId);
    if (!r) return;
    setActiveSessionId(sessionId);
    streamClose.current?.();
    streamClose.current = null;
    setViewRunId(r.id);
    setEvents(r.events);
    setSending(false);
    setTab("run");
    if (window.innerWidth < 840) setSidebarOpen(false);
  }, [boot]);

  const onDuplicateSession = useCallback(async (id?: string) => {
    const sid = id ?? activeSessionId;
    if (!sid) return;
    try {
      const s = await api.duplicateSession(sid);
      await refresh();
      setActiveSessionId(s.id);
      setViewRunId("");
      setEvents([]);
      setTab("run");
      toast.success("会话已复制", s.title);
    } catch (e) { toast.error("复制会话失败", (e as Error).message); }
  }, [activeSessionId, refresh, toast]);

  const startStream = useCallback((runId: string) => {
    streamClose.current?.();
    streamClose.current = api.stream(runId, (ev) => {
      setEvents((prev) => prev.some((x) => x.id === ev.id) ? prev : [...prev, ev]);
      if (ev.type === "run.done") {
        setSending(false);
        void refresh();
        toast.success("运行完成", "结论已就绪");
      } else if (ev.type === "run.failed") {
        setSending(false);
        void refresh();
        toast.error("运行失败", "查看步骤与轨迹定位问题");
      } else if (ev.type === "run.canceled") {
        setSending(false);
        void refresh();
        toast.info("运行已取消", "当前步骤已停止");
      }
      if (ev.type === "checkpoint.created") void refresh();
      if (ev.type === "tool.result" && ev.data) {
        const art = (ev.data as { artifactPath?: string }).artifactPath;
        if (art) void openFile(art).then(() => refresh());
      }
    });
  }, [refresh, openFile]);

  const onRetryRun = useCallback(async (runId?: string) => {
    const rid = runId ?? viewRunId;
    if (!rid) return;
    try {
      const { run } = await api.retryRun(rid);
      setViewRunId(run.id);
      setEvents(run.events);
      setSending(true);
      startStream(run.id);
      toast.success("已重试运行", run.prompt.slice(0, 80));
    } catch (e) { toast.error("重试失败", (e as Error).message); }
  }, [viewRunId, startStream, toast]);

  const onExportMetrics = useCallback(async () => {
    const text = await api.metricsCsv();
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "stacks-metrics.csv"; a.click();
    URL.revokeObjectURL(url);
  }, []);

  const onExportSession = useCallback(async () => {
    if (!activeSessionId) return;
    const blob = await api.exportSession(activeSessionId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = activeSessionId + ".json"; a.click();
    URL.revokeObjectURL(url);
  }, [activeSessionId]);

  const onFileSaved = useCallback((path: string, content: string) => {
    setFileContent(content);
  }, []);

  const onFilesChanged = useCallback(async () => {
    const b = await refresh();
    if (!b) return;
  }, [refresh]);

  const onFileDeleted = useCallback(async (_path: string) => {
    const b = await refresh();
    if (!b) return;
    // Pick a remaining file to display.
    const files: string[] = [];
    const walk = (nodes: typeof b.workspace) => {
      for (const n of nodes) {
        if (n.type === "file") files.push(n.path);
        else walk(n.children || []);
      }
    };
    walk(b.workspace);
    const next = files[0] || "README.md";
    setSelectedFile(next);
    await openFile(next);
  }, [refresh, openFile]);

  const onUpdateMemory = useCallback(async (id: string, patch: { key?: string; value?: string; tags?: string[] }) => {
    const entry = await api.updateMemory(id, patch);
    setBoot((b) => b ? { ...b, memory: b.memory.map((m) => m.id === id ? entry : m) } : b);
    toast.success("记忆已更新", entry.key);
  }, [toast]);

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
      let fresh = false;
      if (!sid) {
        const s = await api.createSession();
        sid = s.id;
        fresh = true;
      }
      const { run } = await api.startRun(sid, prompt, { ...(planPayload || {}), context: contextRef.current });
      // Name a freshly-created or untitled session from the first task (like a normal agent does).
      const title = prompt.replace(/\s+/g, " ").slice(0, 40);
      const sessionNow = boot?.sessions.find((x) => x.id === sid);
      if (fresh || !sessionNow || /^\s*(新会话|New Session|新任务|新会话)\s*$/.test(sessionNow.title)) {
        setBoot((b) => b ? { ...b, sessions: b.sessions.map((x) => x.id === sid ? { ...x, title } : x) } : b);
        void api.renameSession(sid, title).catch(() => {});
      }
      setActiveSessionId(sid);
      setViewRunId(run.id);
      setEvents(run.events);
      setDraft("");
      setTab("run");
      setSending(true);
      startStream(run.id);
      toast.success("已开始运行", run.prompt.slice(0, 80));
    } catch (e) {
      setError((e as Error).message);
      setSending(false);
      toast.error("运行失败", (e as Error).message);
    }
  }, [sending, boot, refresh, openFile, startStream, toast]);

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
      startStream(r.run.id);
    } catch (e) { setError((e as Error).message); toast.error("分支失败", (e as Error).message); }
  }, [viewRunId, refresh, startStream, toast]);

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
    if (!prompt) { toast.info("先输入任务", "在下方对话栏输入一段任务描述再继续"); return; }
    setReviewLoading(true);
    setError("");
    try {
      const r = await api.previewPlan(prompt, undefined, contextRef.current);
      setReview({ prompt, plan: r.plan });
    } catch (e) {
      setError((e as Error).message);
    } finally { setReviewLoading(false); }
  }, [toast]);

  const onApprove = useCallback(async (scope: "once" | "always") => {
    if (!viewRunId) return;
    try {
      await api.approve(viewRunId, scope);
      toast.success(scope === "always" ? "已始终允许该工具" : "已允许一次", scope === "always" ? "后续相同工具自动放行" : undefined);
    } catch (e) { toast.error("审批失败", (e as Error).message); }
  }, [viewRunId, toast]);
  const onDeny = useCallback(async () => {
    if (!viewRunId) return;
    try {
      await api.approve(viewRunId, "denied");
      toast.info("已拒绝该操作", "步骤将被跳过并记录到审计日志");
    } catch (e) { toast.error("审批失败", (e as Error).message); }
  }, [viewRunId, toast]);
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
      toast.success("记忆已添加", entry.key);
    } catch (e) { toast.error("添加记忆失败", (e as Error).message); throw e; }
    finally { setMemoryLoading(false); }
  }, [toast]);
  const onDeleteMemory = useCallback(async (id: string) => {
    try {
      await api.deleteMemory(id);
      setBoot((b) => b ? { ...b, memory: b.memory.filter((m) => m.id !== id) } : b);
      toast.success("记忆已删除");
    } catch (e) { toast.error("删除记忆失败", (e as Error).message); }
  }, [toast]);

  const onPaletteAction = useCallback((action: string) => {
    if (action === "action:new") void createSession();
    else if (action === "action:plan") void openReview();
    else if (action === "action:workspace") setDrawerOpen(true);
    else if (action === "action:metrics") setTab("metrics");
    else if (action === "action:trace") setTab("trace");
    else if (action === "action:theme") setDark((v) => !v);
    else if (action === "action:changelog") setReleaseOpen(true);
    else if (action === "action:models") setModelOpen(true);
    else if (action === "action:settings") setSettingsOpen(true);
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
    onDuplicate={(id) => void onDuplicateSession(id)}
    onRename={renameSession} onPalette={() => setPaletteOpen(true)}
    onQuick={(p) => { setDraft(p); setTab("run"); setSidebarOpen(false); }} onTheme={setDark} onSettings={onSettings}
    onOpenModels={() => setModelOpen(true)}
    onClose={() => setSidebarOpen(false)} />;
  const inspector = boot && <Inspector workspace={boot.workspace} selectedFile={selectedFile} fileContent={fileContent}
    fileLoading={fileLoading} onSelectFile={openFile} settings={boot.settings} onSettings={onSettings} tools={boot.tools}
    tokens={tokens} memory={memory} memoryLoading={memoryLoading} approvals={approvals} onAddMemory={onAddMemory} onDeleteMemory={onDeleteMemory}
    onUpdateMemory={onUpdateMemory} onFilesChanged={onFilesChanged} onFileDeleted={onFileDeleted}
    onFileSaved={onFileSaved} tab={inspectorTab} onTab={setInspectorTab}
    onClose={() => setDrawerOpen(false)} />;

  return (
    <div className="app-shell flex h-dvh w-full overflow-hidden text-fg">
      {medium && sidebarOpen && rail}
      <AnimatePresence>
        {!medium && sidebarOpen && (
          <motion.div key="rail-mobile" className="fixed inset-0 z-40 flex"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <div className="absolute inset-0 bg-[var(--scrim)]" onClick={() => setSidebarOpen(false)} />
            <motion.div className="relative z-10 h-full shadow-[var(--shadow-overlay)]"
              initial={{ x: -56, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -56, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}>
              {rail}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {boot ? (
        <RunCanvas session={activeSession} events={events} settings={boot.settings} onSettings={onSettings} metrics={metrics}
          draft={draft} sending={sending} onDraft={setDraft} onSubmit={submit} onCancel={onCancel}
          onApprove={onApprove} onDeny={onDeny} approvals={approvals} context={context} onContext={setContext}
          onReview={() => void openReview()} onOpenFile={openInDrawer}
          onToggleSidebar={() => setSidebarOpen((v) => !v)} onToggleDrawer={() => setDrawerOpen((v) => !v)}
          onRestoreCheckpoint={onRestoreCheckpoint} onBranch={onBranch} onExportTrace={onExportTrace}
          onRetryRun={() => void onRetryRun()} onDuplicateSession={() => void onDuplicateSession()}
          onExportMetrics={() => void onExportMetrics().then(() => toast.success("指标 CSV 已导出")).catch((e: Error) => toast.error("导出失败", e.message))}
          onOpenSettings={() => setSettingsOpen(true)} onOpenApprovals={() => setApprovalsOpen(true)}
          onOpenTemplates={() => setTemplatesOpen(true)}
          sessionCount={boot.sessions.length}
          drawerOpen={drawerOpen} tab={tab} onTab={setTab} />
      ) : (
        <div className="flex flex-1 flex-col">
          {error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[13px] text-fg-muted">
              <AlertBanner variant="danger" title="无法连接运行时">{error}</AlertBanner>
            </div>
          ) : (
            <div className="flex flex-1 flex-col" aria-label="正在加载" role="status">
              <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border/70 px-4 sm:px-5">
                <div className="size-8 animate-pulse rounded-[10px] bg-subtle" />
                <div className="h-3.5 w-32 animate-pulse rounded bg-subtle" />
                <div className="ml-auto hidden h-7 w-28 animate-pulse rounded-[10px] bg-subtle sm:block" />
              </div>
              <div className="mx-auto w-full max-w-[860px] flex-1 space-y-5 px-6 py-8 sm:px-10">
                <div className="flex items-center gap-3">
                  <div className="size-10 animate-pulse rounded-full bg-subtle" />
                  <div className="h-7 w-40 animate-pulse rounded bg-subtle" />
                </div>
                <div className="h-4 w-3/4 animate-pulse rounded bg-subtle" />
                <div className="h-4 w-2/3 animate-pulse rounded bg-subtle" />
                <div className="mt-8 overflow-hidden rounded-[14px] border border-border/60 bg-subtle/40">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-4 border-b border-border/60 px-4 py-3.5 last:border-b-0">
                      <div className="size-7 animate-pulse rounded-md bg-subtle" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="h-3 animate-pulse rounded bg-subtle" style={{ width: `${78 - i * 12}%` }} />
                        <div className="h-2.5 animate-pulse rounded bg-subtle/70" style={{ width: `${55 - i * 8}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mx-auto w-full max-w-[860px] shrink-0 px-4 pb-4">
                <div className="h-14 animate-pulse rounded-[16px] border border-border/70 bg-surface" />
              </div>
            </div>
          )}
        </div>
      )}
      <AnimatePresence>
        {boot && drawerOpen && (
          <motion.div key="drawer" className="fixed inset-0 z-30 flex justify-end"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <div className="absolute inset-0 bg-[var(--scrim)]" onClick={() => setDrawerOpen(false)} />
            <motion.div className="relative z-10 h-full shadow-[var(--shadow-overlay)]"
              initial={{ x: 56, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 56, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}>
              {inspector}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {boot && (
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} sessions={boot.sessions}
          suggestions={SUGGESTIONS} onSelectSession={selectSession}
          onQuick={(p) => { setDraft(p); setTab("run"); setPaletteOpen(false); }}
          onAction={(a) => { onPaletteAction(a); setPaletteOpen(false); }}
          onSelectFile={(path) => { setInspectorTab("files"); openInDrawer(path); setPaletteOpen(false); }}
          onSelectRun={(sessionId, runId) => { selectRun(sessionId, runId); setPaletteOpen(false); }}
          onSelectMemory={(id) => { setInspectorTab("memory"); setDrawerOpen(true); setPaletteOpen(false); }} />
      )}
      {boot && approvalsOpen && (
        <ApprovalCenter open={approvalsOpen} onClose={() => setApprovalsOpen(false)}
          approvals={approvals} sessions={boot.sessions}
          onApprove={(a, scope) => { void api.approve(a.runId, scope).then(() => void refresh()).catch((e: Error) => toast.error("审批失败", e.message)); }}
          onDeny={(a) => { void api.approve(a.runId, "denied").then(() => void refresh()).catch((e: Error) => toast.error("审批失败", e.message)); }}
          onSelectSession={(id) => { setApprovalsOpen(false); selectSession(id); }} />
      )}
      {boot && settingsOpen && (
        <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} sessionCount={boot.sessions.length}
          onExportMetrics={onExportMetrics} onExportSession={onExportSession} />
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