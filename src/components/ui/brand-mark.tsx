"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * A company or tool's mark in sample data and UI (a connector, a merchant, a sender, an agent's model).
 * UI Stacks ships no brand logo files: pass the logo you are allowed to use as `logo`, or give your app a
 * <BrandLogoProvider logos={…}> once and every <BrandMark name="…"> finds its own. Without one it shows a quiet tile
 * with the name's first letter, so nothing looks broken before you add your logos.
 */

/** A logo by brand name: a node, or a function that draws it at the requested size. On a tile the function also gets the
 * tile's own size: a logo that is a finished disc or app icon (a coin, say) can draw at that size and fill the tile. */
export type BrandLogoEntry = ReactNode | ((size: number, tile?: number) => ReactNode);
export type BrandLogoMap = Record<string, BrandLogoEntry>;

const BrandLogoContext = createContext<BrandLogoMap>({});

/** Names match case- and space-insensitively: "Google Drive", "google-drive" and "googledrive" are one key. */
export const brandKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** `inherit` (default true) adds to the logos of an outer provider; false starts from none. */
export function BrandLogoProvider({ logos, inherit = true, children }: { logos: BrandLogoMap; inherit?: boolean; children: ReactNode }) {
  const parent = useContext(BrandLogoContext);
  const own: BrandLogoMap = {};
  for (const [k, v] of Object.entries(logos)) own[brandKey(k)] = v;
  return <BrandLogoContext.Provider value={inherit ? { ...parent, ...own } : own}>{children}</BrandLogoContext.Provider>;
}

/** The logo for a name from the nearest provider, or undefined. */
export function useBrandLogo(name: string, size: number, tile?: number): ReactNode | undefined {
  const map = useContext(BrandLogoContext);
  const entry = map[brandKey(name)];
  if (entry === undefined) return undefined;
  return typeof entry === "function" ? entry(size, tile) : entry;
}

export interface BrandMarkProps {
  /** The brand, e.g. "Stripe". Also the accessible name when `decorative` is false. */
  name: string;
  /** Your logo for this brand. Overrides the provider. */
  logo?: ReactNode;
  /** Glyph size in px (default 16). */
  size?: number;
  /** "glyph": the mark alone. "tile": the mark on a soft grey rounded tile, the tile `size * 1.75` px. */
  variant?: "glyph" | "tile";
  /** Round tile or letter instead of rounded square. */
  round?: boolean;
  /** Hidden from assistive tech when the name is already written next to it (default true). */
  decorative?: boolean;
  className?: string;
}

export function BrandMark({ name, logo, size = 16, variant = "glyph", round = false, decorative = true, className = "" }: BrandMarkProps) {
  const box = Math.round(size * 1.75);
  const fromProvider = useBrandLogo(name, size, variant === "tile" ? box : undefined);
  const mark = logo ?? fromProvider;
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img" as const, "aria-label": name };
  const letter = (name.trim()[0] ?? "?").toUpperCase();

  if (variant === "tile") {
    return (
      <span
        {...a11y}
        style={{ width: box, height: box, borderRadius: round ? 9999 : Math.round(box * 0.28) }}
        // The logo's own box never cuts it: at a fractional size a round mark would lose its right and bottom edge.
        className={`relative grid shrink-0 place-items-center overflow-hidden bg-[color-mix(in_srgb,var(--fg)_6%,var(--surface))] text-fg [&>svg]:overflow-visible ${className}`}
      >
        {mark ?? (
          <span className="font-medium leading-none" style={{ fontSize: Math.round(size * 0.8) }}>
            {letter}
          </span>
        )}
      </span>
    );
  }

  if (mark) {
    return (
      <span {...a11y} className={`inline-grid shrink-0 place-items-center [&>svg]:overflow-visible ${className}`} style={{ width: size, height: size }}>
        {mark}
      </span>
    );
  }
  return (
    <span
      {...a11y}
      style={{ width: size, height: size, borderRadius: round ? 9999 : Math.max(3, Math.round(size * 0.28)), fontSize: Math.round(size * 0.62) }}
      className={`inline-grid shrink-0 place-items-center bg-muted font-medium leading-none text-fg-muted ${className}`}
    >
      {letter}
    </span>
  );
}
