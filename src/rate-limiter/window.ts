const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
};

/**
 * Parse a window string like "1s", "30s", "5m", "1h", "1d" into seconds.
 *
 * Throws on malformed input so a misconfigured limit fails loudly at startup
 * rather than silently letting everyone through (or blocking everyone).
 */
export function parseWindow(window: string): number {
  const match = /^(\d+)(s|m|h|d)$/.exec(window.trim());
  if (!match) {
    throw new Error(
      `Invalid window "${window}". Expected e.g. "1s", "5m", "1h", "1d".`,
    );
  }
  const value = Number(match[1]);
  if (value <= 0) {
    throw new Error(
      `Invalid window "${window}". Value must be greater than 0.`,
    );
  }
  return value * UNIT_SECONDS[match[2]];
}
