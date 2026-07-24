import { API_KEYS, resolveLimit, TIER_LIMITS } from '../config';

describe('resolveLimit', () => {
  it('returns the tier default for a key', () => {
    expect(resolveLimit({ tier: 'free' })).toEqual(TIER_LIMITS.free);
    expect(resolveLimit({ tier: 'enterprise' })).toEqual(
      TIER_LIMITS.enterprise,
    );
  });
});

describe('API_KEYS fixtures', () => {
  it('maps each demo key to a resolvable limit', () => {
    for (const key of Object.keys(API_KEYS)) {
      const limit = resolveLimit(API_KEYS[key]);
      expect(limit.limit).toBeGreaterThan(0);
      expect(typeof limit.window).toBe('string');
    }
  });
});
