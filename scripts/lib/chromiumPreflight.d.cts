export interface PreflightBrowser {
  newPage(): Promise<{
    setContent(html: string): Promise<void>;
    evaluate(fn: () => unknown): Promise<unknown>;
  }>;
  close(): Promise<void>;
}

export interface ChromiumPreflightResult {
  readonly ok: boolean;
  /** `[test-session-gate] env_chromium_no_frames: ...` when not ok. */
  readonly message: string;
}

export function runChromiumPreflight(options?: {
  launchBrowser?: () => Promise<PreflightBrowser>;
  rafTimeoutMs?: number;
}): Promise<ChromiumPreflightResult>;
