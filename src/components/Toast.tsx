import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastApi {
  push: (kind: ToastKind, title: string, message?: string) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const Ctx = createContext<ToastApi>({ push: () => {}, success: () => {}, error: () => {}, info: () => {} });

export function useToast() {
  return useContext(Ctx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((kind: ToastKind, title: string, message?: string) => {
    const id = Math.random().toString(36).slice(2, 9);
    // Identical title and kind refresh instead of stacking duplicates.
    setItems((prev) => {
      const without = prev.filter((t) => !(t.kind === kind && t.title === title));
      return [...without.slice(-2), { id, kind, title, message }];
    });
    window.setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);

  const api = useMemo<ToastApi>(() => ({
    push,
    success: (title, message) => push("success", title, message),
    error: (title, message) => push("error", title, message),
    info: (title, message) => push("info", title, message),
  }), [push]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 480, damping: 34 }}
            className="toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3 shadow-[var(--shadow-overlay)]"
          >
            <span className={"mt-0.5 shrink-0 " + (t.kind === "success" ? "text-success" : t.kind === "error" ? "text-danger" : "text-select")}>
              {t.kind === "success" ? <CheckCircle2 size={16} /> : t.kind === "error" ? <AlertCircle size={16} /> : <Info size={16} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium leading-5 text-fg">{t.title}</span>
              {t.message && <span className="mt-0.5 block text-[12px] leading-5 text-fg-muted">{t.message}</span>}
            </span>
            <button aria-label="关闭通知" onClick={() => dismiss(t.id)} className="shrink-0 rounded-md p-1 text-fg-subtle hover:bg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
              <X size={14} />
            </button>
          </motion.div>
        ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
