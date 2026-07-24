import { LimitConfig } from './types';

export type Tier = 'free' | 'pro' | 'enterprise';

/**
 * Default limit per tier. Editing a tier here changes every key on that tier —
 * this is the "plans set defaults" layer of the two-layer resolution (Q5).
 *
 * Values are deliberately small so the demo is easy to trigger with curl.
 */
export const TIER_LIMITS: Record<Tier, LimitConfig> = {
  free: { limit: 5, window: '1m' },
  pro: { limit: 60, window: '1m' },
  enterprise: { limit: 1000, window: '1m' },
};

export interface ApiKeyConfig {
  tier: Tier;
  /** Optional per-key override that wins over the tier default (Q5). */
  override?: LimitConfig;
}

/**
 * Demo API-key registry. In production this lives in a config service / Redis
 * and is hot-reloaded; here it's an in-memory map, and the keys double as
 * ready-made curl/test fixtures (see README).
 */
export const API_KEYS: Record<string, ApiKeyConfig> = {
  sk_test_free: { tier: 'free' },
  sk_test_pro: { tier: 'pro' },
  sk_test_enterprise: { tier: 'enterprise' },
  // A pro customer with a negotiated custom limit — override beats the tier.
  sk_test_custom: { tier: 'pro', override: { limit: 10, window: '10s' } },
};

/** Resolve the effective limit for a key: per-key override ?? tier default. */
export function resolveLimit(keyConfig: ApiKeyConfig): LimitConfig {
  return keyConfig.override ?? TIER_LIMITS[keyConfig.tier];
}
