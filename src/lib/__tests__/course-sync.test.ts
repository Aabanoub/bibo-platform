import { describe, expect, it } from 'vitest';
import {
  createUserCourseSyncToken,
  deduplicateNewLessons,
  normalizeArabicDigits,
  parseDurationToMinutes,
  resolveYouTubeRssUrl,
  verifyUserCourseSyncToken,
} from '@/lib/course-sync';

describe('course-sync', () => {
  it('parses MM:SS, HH:MM:SS, English units, and Arabic durations accurately', () => {
    expect(normalizeArabicDigits('٤٢:١٥')).toBe('42:15');
    expect(parseDurationToMinutes('42:35')).toBe(43);
    expect(parseDurationToMinutes('1:10:00')).toBe(70);
    expect(parseDurationToMinutes('45 min')).toBe(45);
    expect(parseDurationToMinutes('٤٥ دقيقة')).toBe(45);
    expect(parseDurationToMinutes('Lesson 4 (1:05:10)')).toBe(65);
    expect(parseDurationToMinutes('')).toBe(30);
  });

  it('deduplicates already synced course lessons case-insensitively across punctuation', () => {
    const incoming = [
      { title: 'Lecture 1: Organic Intro', durationMinutes: 40 },
      { title: 'Lecture 2 — Alkanes & Reactions', durationMinutes: 55, url: 'https://bassthalk.com/l2' },
      { title: 'Lecture 2: Alkanes & Reactions', durationMinutes: 55 },
    ];
    const existing = ['lecture 1 organic intro'];

    const fresh = deduplicateNewLessons(incoming, existing);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toEqual({
      title: 'Lecture 2 — Alkanes & Reactions',
      durationMinutes: 55,
      url: 'https://bassthalk.com/l2',
    });
  });

  it('generates and verifies per-user HMAC Chrome Extension sync tokens cleanly', () => {
    const uid = '11111111-2222-3333-4444-555555555555';
    const token = createUserCourseSyncToken(uid);
    expect(verifyUserCourseSyncToken(token)).toBe(uid);
    expect(verifyUserCourseSyncToken(`${uid}.badsignature`)).toBeNull();
    expect(verifyUserCourseSyncToken('')).toBeNull();
  });

  it('resolves YouTube channel and playlist URLs to official public Atom RSS URLs', () => {
    expect(
      resolveYouTubeRssUrl('https://www.youtube.com/channel/UC1234567890abcdef')
    ).toBe('https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890abcdef');
    expect(
      resolveYouTubeRssUrl('https://www.youtube.com/playlist?list=PLabcdef123456')
    ).toBe('https://www.youtube.com/feeds/videos.xml?playlist_id=PLabcdef123456');
    expect(resolveYouTubeRssUrl('https://bassthalk.com/courses')).toBeNull();
  });
});
