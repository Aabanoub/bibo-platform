import { describe, expect, it } from 'vitest';
import {
  doesUserMatchBroadcastTarget,
  hydrateBroadcastTargeting,
  sanitizeBroadcastPayload,
  sanitizePopupUrl,
  shouldDisplayBroadcast,
  stripBroadcastPrivateTargeting,
  toSafeCssUrl,
  toYouTubeEmbedUrl,
} from '../broadcast-types';

describe('broadcast-types', () => {
  it('sanitizes links cleanly and extracts YouTube embed URLs', () => {
    expect(sanitizePopupUrl('/tasks')).toBe('/tasks');
    expect(sanitizePopupUrl('//evil.com')).toBe('');
    expect(sanitizePopupUrl('javascript:alert(1)')).toBe('');
    expect(sanitizePopupUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://youtu.be/dQw4w9WgXcQ');

    expect(toYouTubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0'
    );
    expect(toYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0'
    );
    expect(toYouTubeEmbedUrl('https://example.supabase.co/video.mp4')).toBeNull();
  });

  it('clamps untrusted element geometry and strips unsafe URLs', () => {
    const clean = sanitizeBroadcastPayload({
      title: '  Big Release  ',
      canvas_width: 99999,
      canvas_height: 50,
      elements: [
        {
          id: 'b1',
          type: 'button',
          x: -500,
          y: 200,
          width: 200,
          height: 50,
          rotation: 720,
          href: 'javascript:evil()',
          text: 'Click',
        },
      ],
    });

    expect(clean.title).toBe('Big Release');
    expect(clean.canvas_width).toBe(1200);
    expect(clean.canvas_height).toBe(240);
    expect(clean.elements[0].x).toBe(-100);
    expect(clean.elements[0].rotation).toBe(180);
    expect(clean.elements[0].href).toBe('');
  });

  it('enforces broadcast active window, schedule bounds, and dismissal frequencies', () => {
    const now = Date.UTC(2026, 11, 24, 12, 0, 0);
    const activeOnce = {
      is_active: true,
      show_frequency: 'once' as const,
      starts_at: new Date(now - 60_000).toISOString(),
      expires_at: new Date(now + 60_000).toISOString(),
    };

    expect(shouldDisplayBroadcast(activeOnce, null, now)).toBe(true);
    expect(shouldDisplayBroadcast(activeOnce, new Date(now - 10_000).toISOString(), now)).toBe(
      false
    );
    expect(shouldDisplayBroadcast({ ...activeOnce, is_active: false }, null, now)).toBe(false);
    expect(
      shouldDisplayBroadcast(
        { ...activeOnce, starts_at: new Date(now + 10_000).toISOString() },
        null,
        now
      )
    ).toBe(false);

    const daily = { ...activeOnce, show_frequency: 'daily' as const };
    expect(
      shouldDisplayBroadcast(daily, new Date(now - 2 * 60 * 60 * 1000).toISOString(), now)
    ).toBe(false);
    expect(
      shouldDisplayBroadcast(daily, new Date(now - 25 * 60 * 60 * 1000).toISOString(), now)
    ).toBe(true);

    const always = { ...activeOnce, show_frequency: 'always' as const };
    expect(
      shouldDisplayBroadcast(always, new Date(now - 1_000).toISOString(), now)
    ).toBe(true);
  });

  it('escapes CSS url() breakouts and strips unsafe color tokens', () => {
    expect(toSafeCssUrl('https://cdn.example.com/a)b"c.png')).toBe(
      'https://cdn.example.com/a%29b%22c.png'
    );
    const cleaned = sanitizeBroadcastPayload({
      background: {
        type: 'solid',
        color: 'red; background-image: url(evil)',
      },
      elements: [
        {
          id: 'e1',
          type: 'text',
          fillColor: 'blue; position: fixed',
        },
      ],
    });
    expect(cleaned.background.color).toBe('#0f172a');
    expect(cleaned.elements[0].fillColor).toBe('#3b82f6');
  });

  it('targets specific users and audience segments cleanly while hiding target metadata from clients', () => {
    const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);

    const specificPayload = sanitizeBroadcastPayload({
      title: 'VIP Notice',
      is_active: true,
      target_mode: 'specific_users',
      target_config: { userIds: ['user-a', 'user-a', ' user-b '] },
    });
    expect(specificPayload.target_mode).toBe('specific_users');
    expect(specificPayload.target_config?.userIds).toEqual(['user-a', 'user-b']);

    expect(doesUserMatchBroadcastTarget(specificPayload, { id: 'user-a', nowMs })).toBe(true);
    expect(doesUserMatchBroadcastTarget(specificPayload, { id: 'user-c', nowMs })).toBe(false);

    // Segment checks (including fallback __targeting hydration inside background)
    const fallbackBgSegment = hydrateBroadcastTargeting({
      id: 'b-seg',
      title: 'Link Telegram',
      is_active: true,
      show_frequency: 'once',
      canvas_width: 680,
      canvas_height: 420,
      background: {
        type: 'solid',
        color: '#0f172a',
        gradientFrom: '#0f172a',
        gradientTo: '#312e81',
        gradientAngle: 135,
        __targeting: {
          target_mode: 'segment',
          target_config: { segment: 'no_telegram' },
        },
      } as never,
      elements: [],
      backdrop_style: 'dark-blur',
      border_color: '#fff',
      border_radius: 16,
    });

    expect(fallbackBgSegment.target_mode).toBe('segment');
    expect(doesUserMatchBroadcastTarget(fallbackBgSegment, { id: 'u1', hasTelegram: false, nowMs })).toBe(true);
    expect(doesUserMatchBroadcastTarget(fallbackBgSegment, { id: 'u2', hasTelegram: true, nowMs })).toBe(false);

    const newSignupTarget = sanitizeBroadcastPayload({
      target_mode: 'segment',
      target_config: { segment: 'new_users_7d' },
    });
    expect(
      doesUserMatchBroadcastTarget(newSignupTarget, {
        id: 'new1',
        createdAt: new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString(),
        nowMs,
      })
    ).toBe(true);
    expect(
      doesUserMatchBroadcastTarget(newSignupTarget, {
        id: 'old1',
        createdAt: new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString(),
        nowMs,
      })
    ).toBe(false);

    const stripped = stripBroadcastPrivateTargeting(fallbackBgSegment);
    expect(stripped.target_mode).toBeUndefined();
    expect(stripped.target_config).toBeUndefined();
    expect((stripped.background as unknown as Record<string, unknown>).__targeting).toBeUndefined();
  });
});
