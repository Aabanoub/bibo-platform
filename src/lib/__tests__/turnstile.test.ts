import { describe, expect, it } from 'vitest';
import { verifyTurnstileToken } from '../turnstile';

describe('verifyTurnstileToken', () => {
  it('rejects empty tokens or missing secret keys without network calls', async () => {
    let called = false;
    const mockFetch: typeof fetch = async () => {
      called = true;
      return new Response('{}');
    };

    const noToken = await verifyTurnstileToken({
      token: '   ',
      secretKey: 'secret-123',
      fetchImpl: mockFetch,
    });
    expect(noToken).toEqual({ ok: false, errorCodes: ['missing-input-response'] });
    expect(called).toBe(false);

    const noSecret = await verifyTurnstileToken({
      token: 'tok-123',
      secretKey: '',
      fetchImpl: mockFetch,
    });
    expect(noSecret).toEqual({ ok: false, errorCodes: ['missing-input-secret'] });
    expect(called).toBe(false);
  });

  it('returns ok=true when Cloudflare siteverify succeeds and omits unknown IP', async () => {
    let capturedBody = '';
    const mockFetch: typeof fetch = async (_url, init) => {
      capturedBody = String(init?.body || '');
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };

    const result = await verifyTurnstileToken({
      token: 'cf-token-abc',
      remoteIp: 'unknown',
      secretKey: 'cf-secret-xyz',
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({ ok: true, errorCodes: [] });
    expect(capturedBody).toContain('secret=cf-secret-xyz');
    expect(capturedBody).toContain('response=cf-token-abc');
    expect(capturedBody).not.toContain('remoteip=');
  });

  it('returns ok=false with error codes when verification fails or errors', async () => {
    const failedFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
        { status: 200 }
      );

    expect(
      await verifyTurnstileToken({
        token: 'bad-tok',
        remoteIp: '203.0.113.5',
        secretKey: 'sec',
        fetchImpl: failedFetch,
      })
    ).toEqual({ ok: false, errorCodes: ['invalid-input-response'] });

    const errorFetch: typeof fetch = async () => {
      throw new Error('timeout');
    };
    expect(
      await verifyTurnstileToken({
        token: 'tok',
        secretKey: 'sec',
        fetchImpl: errorFetch,
      })
    ).toEqual({ ok: false, errorCodes: ['network-error'] });
  });
});
