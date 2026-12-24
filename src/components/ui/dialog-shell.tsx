import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { IconButton } from "./icon-button";

/**
 * DialogShell — one modal contract for every overlay in the app.
 * Big-tech rules applied: 8px spacing ramp, 56px header, 44px touch targets,
 * scrim from --scrim, focus trap + Escape + scrim click, M3 compact full-screen
 * below 600px, motion honors prefers-reduced-motion.
 */
export type DialogSize = "sm" | "md" | "lg" | "xl";

const SIZES: Record<DialogSize, string> = {
  sm: "sm:max-w-[440px]",
  md: "sm:max-w-[560px]",
  lg: "sm:max-w-[720px]",
  xl: "sm:max-w-[880px]",
};

export interface DialogShellProps {
  title: ReactNode;
  icon?: ReactNode;
  description?: ReactNode;
  size?: DialogSize;
  placement?: "center" | "top";
  headerActions?: ReactNode;
  footer?: ReactNode;
  bodyClassName?: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function DialogShell({
  title,
  icon,
  description,
  size = "md",
  placement = "center",
  headerActions,
  footer,
  bodyClassName = "px-4 py-4 sm:px-6 sm:py-6",
  className = "",
  onClose,
  children,
}: DialogShellProps) {
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    const focusables = () => {
      const el = panel.current;
      if (!el) return [] as HTMLElement[];
      return Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      );
    };

    const timer = window.setTimeout(() => {
      const el = panel.current;
      const auto =
        el?.querySelector<HTMLElement>("[data-autofocus]") ||
        el?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled])");
      (auto || focusables()[0] || el)?.focus();
    }, 0);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables();
      if (list.length === 0) {
        event.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = Boolean(panel.current?.contains(active));
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
      body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, []);

  const align = placement === "top" ? "items-stretch sm:items-start sm:px-4 sm:pt-[12vh]" : "items-stretch sm:items-center sm:p-4";

  return createPortal(
    <div className={`fixed inset-0 z-50 flex justify-center ${align}`}>
      <motion.div
        aria-hidden
        className="absolute inset-0 bg-[var(--scrim)]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.18 }}
        onClick={onClose}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.985 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 420, damping: 34 }}
        className={`relative z-10 flex h-full w-full flex-col overflow-hidden bg-bg outline-none sm:h-auto sm:max-h-[min(90dvh,840px)] sm:rounded-[16px] sm:border sm:border-border sm:shadow-[var(--shadow-overlay)] ${SIZES[size]} ${className}`}
      >
        <header className="flex min-h-14 shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-2.5 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="flex items-center gap-2 text-[15px] font-semibold leading-6 tracking-[-0.01em] text-fg">
              {icon}
              {title}
            </h2>
            {description ? <p className="mt-0.5 text-[12px] leading-5 text-fg-muted">{description}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
            <IconButton aria-label="关闭对话框" variant="ghost" size="md" className="min-h-11 min-w-11" onClick={onClose}>
              <X size={16} />
            </IconButton>
          </div>
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>
        {footer ? <footer className="shrink-0 border-t border-border px-4 py-3 sm:px-6">{footer}</footer> : null}
      </motion.div>
    </div>,
    document.body,
  );
}
