export * from "../src/types.ts";
import type { Diagnostic } from "../src/types.ts";

export interface ToolResult {
  ok: boolean;
  data?: unknown;
  preview?: string;
  error?: string;
  durationMs: number;
  artifactPath?: string;
  childRun?: import("../src/types.ts").ChildRun;
  diagnostic?: Diagnostic;
  diff?: import("../src/types.ts").FileDiff;
  version?: number;
}
