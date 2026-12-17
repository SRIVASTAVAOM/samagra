import { safeParseEnv } from '../src/config/env.config';

describe('Environment & JWT_SECRET Fail-Closed Validation', () => {
  it('synthesizes a runtime JWT_SECRET only when NODE_ENV=test and unset', () => {
    const parsed = safeParseEnv({ NODE_ENV: 'test' });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    }
  });

  it.each(['development', 'production'] as const)(
    'rejects missing JWT_SECRET when NODE_ENV=%s',
    (nodeEnv) => {
      const parsed = safeParseEnv({ NODE_ENV: nodeEnv });
      expect(parsed.success).toBe(false);
    }
  );

  it.each(['development', 'production'] as const)(
    'rejects short (<32 chars) JWT_SECRET when NODE_ENV=%s',
    (nodeEnv) => {
      const parsed = safeParseEnv({
        NODE_ENV: nodeEnv,
        JWT_SECRET: 'short_key_under_32_characters!',
      });
      expect(parsed.success).toBe(false);
    }
  );

  it('rejects the retired hardcoded dev fallback secret in production', () => {
    const parsed = safeParseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'super_secret_dev_school_erp_jwt_key_2026_m1',
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts strong (>=32 chars) random JWT_SECRET in production', () => {
    const parsed = safeParseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'a_very_strong_production_secret_key_exceeding_32_characters_12345',
    });
    expect(parsed.success).toBe(true);
  });
});
