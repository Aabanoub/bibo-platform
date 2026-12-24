import { afterEach, describe, expect, it, vi } from 'vitest';

const mockGeneratePlainText = vi.hoisted(() => vi.fn());

vi.mock('@/lib/ai-providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ai-providers')>();
  return {
    ...actual,
    generatePlainText: mockGeneratePlainText,
  };
});

import {
  buildBilingualAudioPrompt,
  inferAudioMimeType,
  normalizeGroqAudioFilename,
  normalizeTranscriptOutput,
  repairBilingualTranscript,
  transcribeAudioWithGroq,
} from '@/lib/ai-media-server';

describe('bilingual voice transcription helpers', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('normalizes Telegram .oga and unknown audio filenames for Groq compatibility', () => {
    expect(normalizeGroqAudioFilename('voice.oga')).toBe('voice.ogg');
    expect(normalizeGroqAudioFilename('clip.webm')).toBe('clip.webm');
    expect(normalizeGroqAudioFilename('note.unknown')).toBe('voice.ogg');
  });

  it('infers normalized audio MIME types across Telegram and browser formats', () => {
    expect(inferAudioMimeType('voice.oga')).toBe('audio/ogg');
    expect(inferAudioMimeType('voice.oga', 'audio/oga')).toBe('audio/ogg');
    expect(inferAudioMimeType('recording.webm', 'audio/webm;codecs=opus')).toBe('audio/webm');
    expect(inferAudioMimeType('lesson.m4a')).toBe('audio/mp4');
    expect(inferAudioMimeType('lecture.mp3')).toBe('audio/mpeg');
    expect(inferAudioMimeType('clip.wav')).toBe('audio/wav');
  });

  it('cleans quotes, fences, and extra whitespace while preserving Arabic and English text', () => {
    expect(
      normalizeTranscriptOutput(
        '```text\n"Add to the   Arabic folder a video called مراجعة نحو duration 71 minutes"\n```'
      )
    ).toBe('Add to the Arabic folder a video called مراجعة نحو duration 71 minutes');

    expect(normalizeTranscriptOutput('')).toBe('');
  });

  it('injects bilingual code-switching rules and deduplicated folder hints into prompts', () => {
    const { geminiSystemPrompt, whisperPrompt } = buildBilingualAudioPrompt([
      'Arabic',
      'Physics',
      'Arabic',
      '  ',
      'Organic Chemistry',
    ]);

    expect(geminiSystemPrompt).toContain('code-switches between English and Arabic');
    expect(geminiSystemPrompt).toContain('NEVER transliterate English words into Arabic letters');
    expect(geminiSystemPrompt).toContain('Arabic, Physics, Organic Chemistry');
    expect(whisperPrompt).toContain('مراجعة نحو');
    expect(whisperPrompt).toContain('Folders: Arabic, Physics, Organic Chemistry');
  });

  it('skips LLM repair for pure English transcripts without Arabic characters', async () => {
    const result = await repairBilingualTranscript('Add task read chapter 4 duration 45 minutes');
    expect(result).toBe('Add task read chapter 4 duration 45 minutes');
    expect(mockGeneratePlainText).not.toHaveBeenCalled();
  });

  it('repairs phonetic Arabic transliterations while keeping Arabic titles intact', async () => {
    mockGeneratePlainText.mockResolvedValueOnce({
      text: 'Add to the Arabic folder a video called مراجعة نحو and its duration is 71 minutes',
      provider: 'groq',
      model: 'llama-3.3-70b-versatile',
    });

    const result = await repairBilingualTranscript(
      'اد تو ذا ارابيك فولدر فيديو اسمه مراجعة نحو ديوريشن 71 مينتس',
      ['Arabic', 'Physics']
    );

    expect(mockGeneratePlainText).toHaveBeenCalledTimes(1);
    expect(result).toBe(
      'Add to the Arabic folder a video called مراجعة نحو and its duration is 71 minutes'
    );
  });

  it('falls back safely to baseline transcript when LLM repair fails or over-expands', async () => {
    const baseline = 'أضف مهمة مراجعة نحو في فولدر Arabic';

    mockGeneratePlainText.mockRejectedValueOnce(new Error('Provider temporarily unavailable'));
    await expect(repairBilingualTranscript(baseline, ['Arabic'])).resolves.toBe(baseline);

    mockGeneratePlainText.mockResolvedValueOnce({
      text: 'A'.repeat(baseline.length * 4 + 80),
      provider: 'groq',
      model: 'llama-3.3-70b-versatile',
    });
    await expect(repairBilingualTranscript(baseline, ['Arabic'])).resolves.toBe(baseline);
  });

  it('passes bilingual prompt and whisper-large-v3 model to Groq fallback API', async () => {
    vi.stubEnv('GROQ_API_KEY', 'test-groq-key');
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        text: 'Add to the Arabic folder a video called مراجعة نحو duration 71 minutes',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const audioBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/ogg' });
    const text = await transcribeAudioWithGroq(audioBlob, 'voice.oga', {
      prompt: 'Bilingual Arabic and English prompt',
    });

    expect(text).toBe('Add to the Arabic folder a video called مراجعة نحو duration 71 minutes');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const sentForm = init.body as FormData;
    expect(sentForm.get('model')).toBe('whisper-large-v3');
    expect(sentForm.get('prompt')).toBe('Bilingual Arabic and English prompt');
    expect((sentForm.get('file') as File).name).toBe('voice.ogg');
  });
});
