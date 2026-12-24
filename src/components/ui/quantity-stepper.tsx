"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform, useReducedMotion, useReducedMotionConfig } from "motion/react";
import { Minus, Plus, Trash2 } from "lucide-react";

const noSubscribe = () => () => {};
/** Reduced motion, read only after hydration so the server and the first client render match. */
function useReduce() {
  const reducedByConfig = useReducedMotionConfig();
  const prefers = Boolean(useReducedMotion() || reducedByConfig);
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && prefers;
}

export type QuantityStepperSize = "sm" | "md";

export interface QuantityStepperProps {
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  size?: QuantityStepperSize;
  /** At the minimum, the minus button turns into a remove button that calls this (a cart line). */
  onRemove?: () => void;
  disabled?: boolean;
  /** Names the value for screen readers, e.g. "Quantity, Linen throw". */
  "aria-label"?: string;
  className?: string;
}

export interface RollingNumberProps {
  value: number;
  /** Turns the number into text, on every frame of the count; defaults to a plain integer. */
  format?: (value: number) => string;
  className?: string;
}

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;
const ring = "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]";

/** Decimal places in the value as written (at most 6), so the frames of a count never show more digits than the value has. */
const places = (n: number) => Math.min(6, (String(n).split(".")[1] ?? "").length);

/** A number that counts from the last shown value to the new one, in place. */
export function RollingNumber({ value, format = (n) => String(n), className = "" }: RollingNumberProps) {
  const reduce = !!useReduce();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const step = 10 ** places(value);
    const controls = animate(from.current, value, {
      duration: reduce ? 0 : 0.6,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        from.current = v;
        setShown(v === value ? v : Math.round(v * step) / step);
      },
    });
    return () => controls.stop();
  }, [value, reduce]);
  const text = format(value);
  return (
    <span className={`relative inline-flex tabular-nums ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex whitespace-pre">
        {format(shown)}
      </span>
    </span>
  );
}

const SIZES: Record<QuantityStepperSize, { box: string; btn: string; icon: number; num: string }> = {
  sm: { box: "h-8 gap-0.5 p-0.5", btn: "size-7", icon: 16, num: "min-w-7 text-[13px] leading-5" },
  md: { box: "h-10 gap-1 p-1", btn: "size-8", icon: 20, num: "min-w-8 text-[15px] leading-[22px]" },
};

/** The strip holds only committed quantities. A reversal reuses the adjacent row.
 * After a hold, remove offscreen rows without changing the resting position. */
function QuantityRoll({ value, min, max }: { value: number; min: number; max: number }) {
  const [strip, setStrip] = useState({ start: 0, rows: [value], target: 0 });
  const { start, rows, target } = strip;
  const last = rows[target - start];
  if (!Object.is(last, value)) {
    const next = target + (value > last ? 1 : -1);
    const lo = Math.min(start, next);
    const copy = next < start ? [value, ...rows] : rows.slice();
    copy[next - lo] = value;
    // Each hold step is 70 ms apart. Keep a few offscreen rows for a quick reversal.
    const first = Math.max(lo, next - 4);
    setStrip({ start: first, rows: copy.slice(first - lo, next + 5 - lo), target: next });
  }
  const offset = useMotionValue(0);
  const y = useTransform(offset, (v) => `${-v * 100}%`);
  useLayoutEffect(() => {
    if (rows.length < 2) return;
    const run = animate(offset, target, {
      duration: 0.18,
      ease: [0.22, 0.75, 0.24, 1],
      onComplete: () => setStrip(s => s === strip ? { start: target, rows: [value], target } : s),
    });
    return () => run.stop();
  }, [strip, offset, target, rows.length, value]);
  // Avoid sizing an ordinary cart row to a sentinel such as Number.MAX_SAFE_INTEGER.
  const bounds = [min, max].filter(n => Number.isFinite(n) && String(n).length <= 6);
  return (
    <span aria-hidden className="relative grid overflow-hidden tabular-nums">
      <span className="invisible col-start-1 row-start-1">{value}</span>
      {bounds.map((n, i) => (
        <span key={i} className="invisible col-start-1 row-start-1">{n}</span>
      ))}
      <motion.span className="absolute inset-0" style={{ y }}>
        {rows.map((n, i) => (
          <span key={start + i} className="absolute inset-0" style={{ top: `${100 * (start + i)}%`, bottom: "auto" }}>{n}</span>
        ))}
      </motion.span>
    </span>
  );
}

export function QuantityStepper({
  value,
  defaultValue = 1,
  onValueChange,
  min = 0,
  max = 99,
  step = 1,
  size = "md",
  onRemove,
  disabled = false,
  "aria-label": ariaLabel = "Quantity",
  className = "",
}: QuantityStepperProps) {
  const reduce = !!useReduce();
  const [own, setOwn] = useState(defaultValue);
  const current = Math.min(max, Math.max(min, value ?? own));
  const s = SIZES[size];
  const removable = Boolean(onRemove) && current <= min;

  // The latest value for the press-and-hold repeat, which runs outside React renders.
  const latest = useRef(current);
  useEffect(() => {
    latest.current = current;
  });
  const hold = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const stopHold = () => {
    clearTimeout(hold.current.t);
    clearInterval(hold.current.i);
    hold.current = {};
  };
  useEffect(() => stopHold, []);
  // Whether the minus button was already Remove when the pointer went down. A press within 400 ms of the button turning
  // into Remove, or of the last ignored press, is a run-on of quick "−" taps, not a decision to remove: it doesn't count,
  // and it keeps the window open, so hammering "−" stops at the minimum and a deliberate tap after a pause removes.
  const downRemovable = useRef(false);
  const removableSince = useRef(0);
  useEffect(() => {
    if (removable) removableSince.current = performance.now();
  }, [removable]);

  const set = (n: number) => {
    const next = Math.min(max, Math.max(min, n));
    if (next === latest.current) return false;
    latest.current = next;
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
    return true;
  };

  /** One step now, then repeat while the pointer stays down. */
  const press = (d: 1 | -1) => {
    if (disabled) return;
    if (d < 0 && removable) return;
    set(latest.current + d * step);
    stopHold();
    hold.current.t = setTimeout(() => {
      hold.current.i = setInterval(() => {
        if (!set(latest.current + d * step)) stopHold();
      }, 70);
    }, 420);
  };

  // Typing digits on the focused value replaces it (a short buffer joins keys typed together).
  const typed = useRef({ text: "", at: 0 });
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    const k = e.key;
    const map: Record<string, number> = {
      ArrowUp: current + step,
      ArrowRight: current + step,
      ArrowDown: current - step,
      ArrowLeft: current - step,
      PageUp: current + step * 10,
      PageDown: current - step * 10,
      Home: min,
      End: max,
    };
    if (k in map) {
      e.preventDefault();
      set(map[k]);
    } else if (/^\d$/.test(k)) {
      e.preventDefault();
      const now = Date.now();
      const text = now - typed.current.at < 700 ? typed.current.text + k : k;
      typed.current = { text, at: now };
      set(Number(text));
    } else if ((k === "Delete" || k === "Backspace") && onRemove && current <= min) {
      e.preventDefault();
      onRemove();
    }
  };

  const tap = reduce || disabled ? undefined : { scale: 0.92 };
  const btn = `grid ${s.btn} shrink-0 place-items-center rounded-full bg-surface text-fg shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.06),0_2px_4px_rgb(0_0_0/0.04)] transition-opacity dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08),0_1px_2px_rgb(0_0_0/0.4)] disabled:cursor-not-allowed disabled:opacity-40 ${ring}`;
  const swap = reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6, rotate: -30 };
  const minusIcon: ReactNode = removable ? <Trash2 size={s.icon - 2} strokeWidth={1.5} /> : <Minus size={s.icon} strokeWidth={1.5} />;

  return (
    <div
      className={`inline-flex shrink-0 items-center rounded-full bg-muted ${s.box} ${disabled ? "opacity-50" : ""} ${className}`}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
    >
      <motion.button
        type="button"
        tabIndex={-1}
        // Remove names what goes: "Quantity, Linen throw" reads "Remove Linen throw"; the bare default reads "Remove item".
        aria-label={removable ? `Remove ${ariaLabel.replace(/^quantity\b,?\s*/i, "") || "item"}` : "Decrease"}
        disabled={disabled || (!removable && current <= min)}
        whileTap={tap}
        onPointerDown={(e) => {
          const now = performance.now();
          downRemovable.current = removable && now - removableSince.current >= 400;
          if (removable && !downRemovable.current) removableSince.current = now;
          if (e.button === 0) press(-1);
        }}
        onClick={(e) => {
          // pointer presses were handled on pointer down; this is a keyboard or assistive click.
          // A press that only stepped down to the minimum must not also remove the line on release.
          if (removable) {
            if (e.detail === 0 || downRemovable.current) onRemove?.();
            return;
          }
          if (e.detail === 0) set(latest.current - step);
        }}
        className={btn}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={removable ? "remove" : "minus"} initial={swap} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={swap} transition={spring} className="flex">
            {minusIcon}
          </motion.span>
        </AnimatePresence>
      </motion.button>

      <span
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuenow={current}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-disabled={disabled || undefined}
        onKeyDown={disabled ? undefined : onKeyDown}
        className={`grid h-full place-items-center rounded-full px-1 text-center font-medium text-fg ${s.num} ${ring}`}
      >
        {reduce ? current : <QuantityRoll value={current} min={min} max={max} />}
      </span>

      <motion.button
        type="button"
        tabIndex={-1}
        aria-label="Increase"
        disabled={disabled || current >= max}
        whileTap={tap}
        onPointerDown={(e) => {
          if (e.button === 0) press(1);
        }}
        onClick={(e) => {
          if (e.detail === 0) set(latest.current + step);
        }}
        className={btn}
      >
        <Plus size={s.icon} strokeWidth={1.5} />
      </motion.button>
    </div>
  );
}
