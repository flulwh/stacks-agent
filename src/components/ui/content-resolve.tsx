"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { motion, useReducedMotion, useReducedMotionConfig } from "motion/react";

export type ResolveOrder = "flow" | "together" | "random";

export interface ContentResolveProps {
  /**
   * True while the content is still being made: its text, images and pills show as skeleton bars in their real
   * places. Turning it false resolves the real content in, piece by piece, under a soft light. Turning it true
   * again folds back to the skeleton.
   */
  loading: boolean;
  /**
   * The real content. It has to be rendered while loading too (with placeholder or final values): the skeleton
   * is measured from it, so the bars sit exactly where the content lands.
   */
  children: ReactNode;
  /** "flow" (reading order, the default), "together" (all at once) or "random". */
  order?: ResolveOrder;
  /** 1 is the default pace, 2 twice as fast, 0.5 half as fast. */
  speed?: number;
  /** Seed for the "random" order, so it is the same on the server and the client. */
  seed?: number;
  /** Read out while loading. Default "Generating". */
  label?: string;
  /** Called once the last piece has resolved. */
  onResolved?: () => void;
  className?: string;
}

const noSubscribe = () => () => {};
/** Reduced motion, read only after hydration so the server and the first client render match. */
function useReduce() {
  const reducedByConfig = useReducedMotionConfig();
  const prefers = Boolean(useReducedMotion() || reducedByConfig);
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && prefers;
}

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Elements that resolve as one block, whatever is inside them. */
const MEDIA = new Set(["img", "svg", "video", "canvas", "picture", "iframe", "input", "textarea", "select", "progress"]);

const hasOwnText = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
const isBlock = (el: Element) => el.hasAttribute("data-resolve") || MEDIA.has(el.tagName.toLowerCase());

/**
 * The pieces that resolve: elements holding text directly, media, and anything marked `data-resolve`. Everything
 * around them (cards, rows, panels) stays visible, so the skeleton keeps the real surfaces. `data-resolve-skip`
 * leaves an element alone.
 */
function findPieces(root: HTMLElement): Element[] {
  if (hasOwnText(root)) return [root];
  const out: Element[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (c.hasAttribute("data-resolve-skip")) continue;
      if (isBlock(c) || hasOwnText(c)) out.push(c);
      else walk(c);
    }
  };
  walk(root);
  return out;
}

/** A visible fill, image or shadow: the piece shows as one rounded block (a pill, a button, a badge). */
function hasSurface(cs: CSSStyleDeclaration) {
  const bg = cs.backgroundColor.replace(/\s/g, "");
  const clear = bg === "transparent" || /,0\)$/.test(bg) || /\/0\)$/.test(bg);
  return !clear || cs.backgroundImage !== "none" || cs.boxShadow !== "none";
}

type Bar = {
  key: string;
  piece: number;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  /** Where the piece's wipe starts and ends across this bar (0–1 of the wipe). */
  p0: number;
  p1: number;
};

const PAD = 6;

/** Skeleton bars in content coordinates: one per text line, one per block. Divides out any CSS zoom on the page. */
function measure(root: HTMLElement, pieces: Element[]): Bar[] {
  const c = root.getBoundingClientRect();
  const k = root.offsetWidth ? c.width / root.offsetWidth : 1;
  const bars: Bar[] = [];
  pieces.forEach((el, i) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const box = el.getBoundingClientRect();
    const lx = (box.left - c.left) / k - PAD;
    const lw = box.width / k + PAD * 2;
    const span = (x: number, w: number) => ({ p0: Math.max(0, (x - lx) / lw), p1: Math.min(1, (x + w - lx) / lw) });
    if (isBlock(el) || hasSurface(cs)) {
      const x = (box.left - c.left) / k;
      const y = (box.top - c.top) / k;
      const w = box.width / k;
      const h = box.height / k;
      if (w < 2 || h < 2) return;
      const raw = cs.borderTopLeftRadius;
      const r0 = raw.endsWith("%") ? (Math.min(w, h) * parseFloat(raw)) / 100 : parseFloat(raw) || 0;
      const r = Math.min(Math.max(r0, 8), Math.min(w, h) / 2);
      bars.push({ key: `${i}`, piece: i, x, y, w, h, r, ...span(x, w) });
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects())
      .filter((r) => r.width > 1 && r.height > 1)
      .map((r) => ({ l: (r.left - c.left) / k, r: (r.right - c.left) / k, m: (r.top + r.height / 2 - c.top) / k, h: r.height / k }))
      .sort((a, b) => a.m - b.m);
    const lines: { l: number; r: number; m: number; h: number }[] = [];
    for (const r of rects) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(r.m - last.m) < Math.max(last.h, r.h) * 0.5) {
        last.l = Math.min(last.l, r.l);
        last.r = Math.max(last.r, r.r);
        last.h = Math.max(last.h, r.h);
      } else lines.push({ ...r });
    }
    const h = Math.max(6, Math.round((parseFloat(cs.fontSize) || 14) * 0.62));
    lines.forEach((ln, j) => {
      const w = ln.r - ln.l;
      bars.push({ key: `${i}-${j}`, piece: i, x: ln.l, y: ln.m - h / 2, w, h, r: h / 2, ...span(ln.l, w) });
    });
  });
  return bars;
}

/** A seeded shuffle of 0…n-1, as ranks. */
function ranks(n: number, order: ResolveOrder, seed: number) {
  const idx = Array.from({ length: n }, (_, i) => i);
  if (order !== "random") return idx;
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffled = [...idx];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const rank: number[] = [];
  shuffled.forEach((piece, r) => (rank[piece] = r));
  return rank;
}

type Phase = "pending" | "resolving" | "done";

/**
 * Shows any content being generated: while `loading`, each line of text, image and pill is a skeleton bar in its
 * real place under a slow shimmer. When it turns false, a soft neutral light sweeps across each bar and the real
 * piece wipes in behind it, in reading order, all together or at random.
 */
export function ContentResolve({ loading, children, order = "flow", speed = 1, seed = 7, label = "生成中", onResolved, className = "" }: ContentResolveProps) {
  const reduce = useReduce();
  const content = useRef<HTMLDivElement>(null);
  const pieces = useRef<Element[]>([]);
  const held = useRef(new Map<Element, Animation>());
  const reveals = useRef<Animation[]>([]);
  const shown = useRef(!loading);
  const resolved = useRef(onResolved);
  useEffect(() => {
    resolved.current = onResolved;
  });

  const [phase, setPhase] = useState<Phase>(loading ? "pending" : "done");
  const [prev, setPrev] = useState(loading);
  if (prev !== loading) {
    setPrev(loading);
    setPhase(loading ? "pending" : "resolving");
  }
  const [ready, setReady] = useState(!loading);
  const [bars, setBars] = useState<Bar[]>([]);
  const [count, setCount] = useState(0);
  const [width, setWidth] = useState(0);
  const pace = Math.min(4, Math.max(0.25, speed));
  const wipe = 760 / pace;
  const stagger = order === "together" ? 0 : 95 / pace;
  // When each piece starts, in ms: the same numbers drive the bars (here) and the pieces (in the effect).
  const delays = ranks(count, order, seed).map((r) => r * stagger);

  useIso(() => {
    const root = content.current;
    if (!root) return;
    if (phase === "pending") {
      reveals.current.forEach((a) => a.cancel());
      reveals.current = [];
      let alive = true;
      const fade = shown.current && !reduce;
      const remeasure = () => {
        if (!alive) return;
        setWidth(root.offsetWidth);
        setBars(measure(root, pieces.current));
      };
      const sync = () => {
        const found = findPieces(root);
        for (const el of found) {
          if (held.current.has(el)) continue;
          // Hidden with an animation, not a style: React never fights it and cancelling leaves no trace.
          held.current.set(
            el,
            el.animate(
              fade ? [{ opacity: 1, filter: "blur(0px)" }, { opacity: 0, filter: "blur(4px)" }] : [{ opacity: 0 }, { opacity: 0 }],
              { duration: fade ? 220 : 1, fill: "forwards", easing: "ease-out" },
            ),
          );
        }
        pieces.current = found;
        setCount(found.length);
        remeasure();
      };
      sync();
      setReady(true);
      const ro = new ResizeObserver(remeasure);
      ro.observe(root);
      const mo = new MutationObserver(sync);
      mo.observe(root, { childList: true, subtree: true, characterData: true });
      document.fonts?.ready.then(remeasure);
      root.addEventListener("load", remeasure, true);
      return () => {
        alive = false;
        ro.disconnect();
        mo.disconnect();
        root.removeEventListener("load", remeasure, true);
      };
    }
    if (phase === "resolving") {
      const list = pieces.current;
      const d = delays;
      held.current.forEach((a) => a.cancel());
      held.current.clear();
      shown.current = true;
      if (reduce || !list.length) {
        setPhase("done");
        resolved.current?.();
        return;
      }
      list.forEach((el, i) => {
        const media = isBlock(el);
        reveals.current.push(
          el.animate([{ clipPath: `inset(-${PAD}px 100% -${PAD}px -${PAD}px)` }, { clipPath: `inset(-${PAD}px -${PAD}px -${PAD}px -${PAD}px)` }], { duration: wipe, delay: d[i] ?? 0, easing: "linear", fill: "backwards" }),
          el.animate(
            [
              { opacity: 0, filter: "blur(6px)", transform: media ? "scale(1.03)" : "none" },
              { opacity: 1, filter: "blur(0px)", transform: "none" },
            ],
            { duration: wipe * 1.1, delay: d[i] ?? 0, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
          ),
        );
      });
      const id = window.setTimeout(() => {
        setPhase("done");
        resolved.current?.();
      }, Math.max(0, ...d) + wipe * 1.1 + 40);
      return () => {
        window.clearTimeout(id);
        reveals.current.forEach((a) => a.cancel());
        reveals.current = [];
      };
    }
  }, [phase]);

  // Unmounting: nothing stays hidden or half revealed.
  useEffect(() => {
    const hold = held.current;
    return () => {
      hold.forEach((a) => a.cancel());
      hold.clear();
      reveals.current.forEach((a) => a.cancel());
    };
  }, []);

  const pending = phase === "pending";
  const resolving = phase === "resolving";
  const base = "color-mix(in srgb, var(--fg) 8%, transparent)";
  const shimmer = "linear-gradient(100deg, transparent 42%, color-mix(in srgb, var(--fg) 7%, transparent) 50%, transparent 58%)";
  const W = Math.max(1, width);

  return (
    <div aria-busy={pending || resolving} className={`relative ${className}`}>
      <div ref={content} inert={pending} style={ready ? undefined : { opacity: 0 }}>
        {children}
      </div>
      {phase !== "done" && (
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {bars.map((b) => {
            const delay = (delays[b.piece] ?? 0) / 1000;
            const dur = wipe / 1000;
            const times = [0, b.p0, Math.max(b.p0, b.p1), 1];
            return (
              <div key={b.key} className="absolute" style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
                <motion.div
                  className="absolute inset-0"
                  style={{ borderRadius: b.r, backgroundColor: base, backgroundImage: reduce ? undefined : shimmer, backgroundSize: `${W * 3}px 100%`, backgroundRepeat: "no-repeat" }}
                  initial={{ opacity: 0, clipPath: `inset(0px 0px 0px 0px round ${b.r}px)`, backgroundPositionX: `${-2 * W - b.x}px` }}
                  animate={{
                    opacity: 1,
                    clipPath: resolving ? [`inset(0px 0px 0px 0px round ${b.r}px)`, `inset(0px 0px 0px 0px round ${b.r}px)`, `inset(0px 0px 0px ${b.w}px round ${b.r}px)`, `inset(0px 0px 0px ${b.w}px round ${b.r}px)`] : `inset(0px 0px 0px 0px round ${b.r}px)`,
                    backgroundPositionX: reduce ? `${-b.x}px` : [`${-2 * W - b.x}px`, `${-b.x}px`],
                  }}
                  transition={{
                    opacity: { duration: reduce ? 0 : 0.2 },
                    clipPath: resolving ? { duration: dur, delay, times, ease: "linear" } : { duration: 0 },
                    backgroundPositionX: reduce ? { duration: 0 } : { duration: 1.8, ease: "linear", repeat: Infinity },
                  }}
                />
                {resolving && !reduce && (
                  <motion.span
      className="absolute -inset-y-1.5 left-0 w-6 rounded-full bg-[radial-gradient(closest-side,var(--fg-muted),transparent)] blur-[1px]"
                    initial={{ x: -12, opacity: 0 }}
                    animate={{ x: [-12, -12, b.w - 12, b.w - 12], opacity: [0, 1, 1, 0] }}
                    transition={{ duration: dur, delay, times, ease: "linear" }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
      <span role="status" className="sr-only">
        {pending ? `${label}…` : ""}
      </span>
    </div>
  );
}
