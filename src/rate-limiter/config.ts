import { LimitConfig } from './types';

export type Tier = 'free' | 'pro' | 'enterprise';
export interface ApiKeyConfig {
  tier: Tier;
}

export const TIER_LIMITS: Record<Tier, LimitConfig> = {
  free: { limit: 5, window: '1m' },
  pro: { limit: 60, window: '1m' },
  enterprise: { limit: 1000, window: '1m' },
};

export const API_KEYS: Record<string, ApiKeyConfig> = {
  sk_test_free: { tier: 'free' },
  sk_test_pro: { tier: 'pro' },
  sk_test_enterprise: { tier: 'enterprise' },
};

/** Resolve the effective limit for a key from its tier. */
export function resolveLimit(keyConfig: ApiKeyConfig): LimitConfig {
  return TIER_LIMITS[keyConfig.tier];
}
