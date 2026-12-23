import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSupabaseAdmin, hasValidServiceRoleKey } from '@/lib/supabase-admin';

describe('supabase-admin', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('validates real JWT service role keys and rejects placeholders', () => {
    expect(hasValidServiceRoleKey('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def')).toBe(true);
    expect(hasValidServiceRoleKey('placeholder-service-key')).toBe(false);
    expect(hasValidServiceRoleKey('')).toBe(false);
    expect(hasValidServiceRoleKey(undefined)).toBe(false);
  });

  it('throws when NEXT_PUBLIC_SUPABASE_URL is missing', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJ.fake.jwt';
    expect(() => getSupabaseAdmin()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('throws in strict requireServiceRole mode when only anon key is configured', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-value';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'placeholder-service-key';

    expect(() => getSupabaseAdmin({ requireServiceRole: true })).toThrow(
      /SUPABASE_SERVICE_ROLE_KEY/
    );
    expect(() => getSupabaseAdmin({ requireServiceRole: false })).not.toThrow();
  });
});
