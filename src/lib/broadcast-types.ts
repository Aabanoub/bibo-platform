/**
 * Pure domain types, preset templates, coordinate sanitizers, YouTube embed helpers,
 * and visibility-window filters for the Evolve Owner Broadcast Studio.
 */

export type CanvasElementType = 'text' | 'shape' | 'image' | 'video' | 'button';

export type ShapeKind =
  | 'rectangle'
  | 'rounded'
  | 'circle'
  | 'pill'
  | 'star'
  | 'arrow-right'
  | 'badge';

export interface CanvasElement {
  id: string;
  type: CanvasElementType;
  /** Left position in logical canvas pixels relative to `canvas_width`. */
  x: number;
  /** Top position in logical canvas pixels relative to `canvas_height`. */
  y: number;
  /** Width in logical canvas pixels. */
  width: number;
  /** Height in logical canvas pixels. */
  height: number;
  /** Rotation in degrees (-180..180). */
  rotation: number;
  zIndex: number;
  opacity: number;
  // Text, shape & button styling
  text?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold' | 'black';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  textColor?: string;
  fillColor?: string;
  fillGradientTo?: string;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  shadow?: boolean;
  shapeKind?: ShapeKind;
  // Media & actions
  mediaUrl?: string;
  objectFit?: 'cover' | 'contain';
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  href?: string;
}

export interface CanvasBackground {
  type: 'solid' | 'gradient' | 'image';
  color: string;
  gradientFrom: string;
  gradientTo: string;
  gradientAngle: number;
  imageUrl?: string;
}

export type ShowFrequency = 'once' | 'daily' | 'always';
export type BackdropStyle = 'dark-blur' | 'neon-glow' | 'soft-tint';

export type BroadcastTargetMode = 'all' | 'segment' | 'specific_users';

export type BroadcastAudienceSegment =
  | 'telegram_linked'
  | 'no_telegram'
  | 'google_oauth'
  | 'email_password'
  | 'new_users_7d'
  | 'active_users_7d'
  | 'verified_users'
  | 'unverified_users';

export interface BroadcastTargetConfig {
  segment?: BroadcastAudienceSegment;
  userIds?: string[];
}

export const BROADCAST_SEGMENT_OPTIONS: ReadonlyArray<{
  id: BroadcastAudienceSegment;
  label: string;
  description: string;
}> = [
  { id: 'telegram_linked', label: 'Telegram Connected', description: 'Users with a linked Telegram chat ID' },
  { id: 'no_telegram', label: 'Not Connected to Telegram', description: 'Users who have not linked Telegram yet' },
  { id: 'google_oauth', label: 'Google Sign-In Users', description: 'Users registered via Google OAuth' },
  { id: 'email_password', label: 'Email & Password Users', description: 'Users registered with email/password' },
  { id: 'new_users_7d', label: 'New Signups (Last 7 Days)', description: 'Accounts created within the past 7 days' },
  { id: 'active_users_7d', label: 'Active Users (Last 7 Days)', description: 'Users signed in within the past 7 days' },
  { id: 'verified_users', label: 'Verified Accounts', description: 'Users with confirmed email or Google auth' },
  { id: 'unverified_users', label: 'Pending Verification', description: 'Accounts awaiting email confirmation' },
];

export interface BroadcastViewerContext {
  id: string;
  email?: string | null;
  provider?: string | null;
  providers?: string[] | null;
  isVerified?: boolean;
  createdAt?: string | null;
  lastSignInAt?: string | null;
  hasTelegram?: boolean;
  nowMs?: number;
}

export interface PopupBroadcast {
  id: string;
  title: string;
  is_active: boolean;
  show_frequency: ShowFrequency;
  canvas_width: number;
  canvas_height: number;
  background: CanvasBackground;
  elements: CanvasElement[];
  backdrop_style: BackdropStyle;
  border_color: string;
  border_radius: number;
  target_mode?: BroadcastTargetMode;
  target_config?: BroadcastTargetConfig;
  starts_at?: string | null;
  expires_at?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export const DEFAULT_CANVAS_BACKGROUND: CanvasBackground = {
  type: 'gradient',
  color: '#0f172a',
  gradientFrom: '#0f172a',
  gradientTo: '#312e81',
  gradientAngle: 135,
  imageUrl: '',
};

export const BROADCAST_TEMPLATES: Record<
  string,
  Pick<
    PopupBroadcast,
    'title' | 'canvas_width' | 'canvas_height' | 'background' | 'elements' | 'border_color' | 'border_radius'
  >
> = {
  launch: {
    title: 'New Feature Drop',
    canvas_width: 680,
    canvas_height: 420,
    border_color: 'rgba(34, 211, 238, 0.45)',
    border_radius: 24,
    background: {
      type: 'gradient',
      color: '#0f172a',
      gradientFrom: '#090d1a',
      gradientTo: '#1e1b4b',
      gradientAngle: 135,
      imageUrl: '',
    },
    elements: [
      {
        id: 'el-badge',
        type: 'shape',
        shapeKind: 'pill',
        x: 40,
        y: 34,
        width: 175,
        height: 34,
        rotation: 0,
        zIndex: 2,
        opacity: 1,
        text: 'WHAT IS NEW',
        fontSize: 12,
        fontWeight: 'black',
        textAlign: 'center',
        textColor: '#082f49',
        fillColor: '#22d3ee',
        fillGradientTo: '#a855f7',
        borderWidth: 0,
        borderRadius: 999,
      },
      {
        id: 'el-star',
        type: 'shape',
        shapeKind: 'star',
        x: 560,
        y: 36,
        width: 72,
        height: 72,
        rotation: 12,
        zIndex: 1,
        opacity: 0.9,
        fillColor: '#facc15',
        borderWidth: 0,
        shadow: true,
      },
      {
        id: 'el-heading',
        type: 'text',
        x: 40,
        y: 90,
        width: 500,
        height: 92,
        rotation: 0,
        zIndex: 3,
        opacity: 1,
        text: 'Evolve Just Got Smarter!',
        fontSize: 38,
        fontWeight: 'black',
        textAlign: 'left',
        textColor: '#ffffff',
        fillColor: 'transparent',
        borderWidth: 0,
      },
      {
        id: 'el-body',
        type: 'text',
        x: 40,
        y: 190,
        width: 580,
        height: 95,
        rotation: 0,
        zIndex: 4,
        opacity: 1,
        text: 'Welcome to the newest update! Move shapes, add videos or announcements freely and reach every user right here.',
        fontSize: 17,
        fontWeight: 'normal',
        textAlign: 'left',
        textColor: '#cbd5e1',
        fillColor: 'transparent',
        borderWidth: 0,
      },
      {
        id: 'el-cta',
        type: 'button',
        x: 40,
        y: 324,
        width: 220,
        height: 50,
        rotation: 0,
        zIndex: 5,
        opacity: 1,
        text: 'Explore Workspace',
        fontSize: 15,
        fontWeight: 'bold',
        textAlign: 'center',
        textColor: '#ffffff',
        fillColor: '#2563eb',
        fillGradientTo: '#7c3aed',
        borderRadius: 16,
        href: '/',
        shadow: true,
      },
    ],
  },
  blank: {
    title: 'Blank Canvas',
    canvas_width: 680,
    canvas_height: 420,
    border_color: 'rgba(148, 163, 184, 0.35)',
    border_radius: 20,
    background: {
      type: 'gradient',
      color: '#0f172a',
      gradientFrom: '#0f172a',
      gradientTo: '#1e293b',
      gradientAngle: 145,
      imageUrl: '',
    },
    elements: [
      {
        id: 'el-welcome',
        type: 'text',
        x: 110,
        y: 155,
        width: 460,
        height: 90,
        rotation: 0,
        zIndex: 1,
        opacity: 1,
        text: 'Insert text, shapes, images, or video and drag anywhere!',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        textColor: '#f8fafc',
        fillColor: 'transparent',
        borderWidth: 0,
      },
    ],
  },
};

/**
 * Validates that a link or media URL uses safe internal paths or `http:` / `https:` URLs.
 */
export function sanitizePopupUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 1000);
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Converts a YouTube watch/short/share URL into a safe `youtube-nocookie.com/embed/...`
 * URL when detected, or returns `null` for direct MP4/WebM media streams.
 */
export function toYouTubeEmbedUrl(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    let videoId = '';

    if (host === 'youtu.be') {
      videoId = parsed.pathname.replace(/^\//, '').split('/')[0] || '';
    } else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.split('/embed/')[1]?.split('/')[0] || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/shorts/')[1]?.split('/')[0] || '';
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeCssColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed || /[;{}()\\<>'"`]/.test(trimmed) && !/^(?:rgba?|hsla?)\(\s*[\d.,\s%]+\)$/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

/** Escapes quotes, parentheses, backslashes, and whitespace for safe `url("...")` CSS interpolation. */
export function toSafeCssUrl(raw: unknown): string {
  const safe = sanitizePopupUrl(raw);
  if (!safe) return '';
  const map: Record<string, string> = {
    '"': '%22',
    "'": '%27',
    '(': '%28',
    ')': '%29',
    '\\': '%5C',
    '\n': '%0A',
    '\r': '%0D',
    '\t': '%09',
  };
  return safe.replace(/["'()\\\n\r\t]/g, (ch) => map[ch] || '');
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/**
 * Normalizes and sanitizes untrusted broadcast payloads from client editors before
 * storing them into Supabase.
 */
export function sanitizeBroadcastPayload(raw: any): Omit<PopupBroadcast, 'id'> {
  const canvasWidth = Math.round(clamp(raw?.canvas_width, 320, 1200, 680));
  const canvasHeight = Math.round(clamp(raw?.canvas_height, 240, 900, 420));

  const rawBg = raw?.background || {};
  const bgType =
    rawBg.type === 'solid' || rawBg.type === 'image' ? rawBg.type : 'gradient';

  const background: CanvasBackground = {
    type: bgType,
    color: sanitizeCssColor(rawBg.color, '#0f172a'),
    gradientFrom: sanitizeCssColor(rawBg.gradientFrom, '#0f172a'),
    gradientTo: sanitizeCssColor(rawBg.gradientTo, '#312e81'),
    gradientAngle: Math.round(clamp(rawBg.gradientAngle, 0, 360, 135)),
    imageUrl: sanitizePopupUrl(rawBg.imageUrl),
  };

  const validTypes = new Set<CanvasElementType>(['text', 'shape', 'image', 'video', 'button']);
  const validShapes = new Set<ShapeKind>([
    'rectangle',
    'rounded',
    'circle',
    'pill',
    'star',
    'arrow-right',
    'badge',
  ]);

  const rawElements = Array.isArray(raw?.elements) ? raw.elements.slice(0, 40) : [];
  const elements: CanvasElement[] = rawElements.map((item: any, idx: number) => {
    const type: CanvasElementType = validTypes.has(item?.type) ? item.type : 'text';
    const fontWeight =
      item?.fontWeight === 'bold' || item?.fontWeight === 'black'
        ? item.fontWeight
        : 'normal';
    const textAlign =
      item?.textAlign === 'left' || item?.textAlign === 'right'
        ? item.textAlign
        : 'center';

    return {
      id:
        typeof item?.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `el-${Date.now()}-${idx}`,
      type,
      x: Math.round(clamp(item?.x, -100, canvasWidth + 100, 40)),
      y: Math.round(clamp(item?.y, -100, canvasHeight + 100, 40)),
      width: Math.round(clamp(item?.width, 20, canvasWidth * 2, 180)),
      height: Math.round(clamp(item?.height, 20, canvasHeight * 2, 80)),
      rotation: Math.round(clamp(item?.rotation, -180, 180, 0)),
      zIndex: Math.round(clamp(item?.zIndex, 1, 100, idx + 1)),
      opacity: Number(clamp(item?.opacity, 0.05, 1, 1).toFixed(2)),
      text: typeof item?.text === 'string' ? item.text.slice(0, 2000) : '',
      fontSize: Math.round(clamp(item?.fontSize, 8, 120, 18)),
      fontWeight,
      fontStyle: item?.fontStyle === 'italic' ? 'italic' : 'normal',
      textAlign,
      textColor: sanitizeCssColor(item?.textColor, '#ffffff'),
      fillColor:
        item?.fillColor === 'transparent'
          ? 'transparent'
          : sanitizeCssColor(item?.fillColor, '#3b82f6'),
      fillGradientTo: item?.fillGradientTo ? sanitizeCssColor(item.fillGradientTo, '') : '',
      borderColor: sanitizeCssColor(item?.borderColor, 'rgba(255,255,255,0.2)'),
      borderWidth: Math.round(clamp(item?.borderWidth, 0, 20, 0)),
      borderRadius: Math.round(clamp(item?.borderRadius, 0, 999, 12)),
      shadow: Boolean(item?.shadow),
      shapeKind: validShapes.has(item?.shapeKind) ? item.shapeKind : 'rounded',
      mediaUrl: sanitizePopupUrl(item?.mediaUrl),
      objectFit: item?.objectFit === 'contain' ? 'contain' : 'cover',
      autoplay: Boolean(item?.autoplay),
      muted: item?.muted !== false,
      loop: Boolean(item?.loop ?? true),
      href: sanitizePopupUrl(item?.href),
    };
  });

  const freq: ShowFrequency =
    raw?.show_frequency === 'always' || raw?.show_frequency === 'daily'
      ? raw.show_frequency
      : 'once';

  const backdrop: BackdropStyle =
    raw?.backdrop_style === 'neon-glow' || raw?.backdrop_style === 'soft-tint'
      ? raw.backdrop_style
      : 'dark-blur';

  const parseDateIso = (val: unknown): string | null => {
    if (typeof val !== 'string' || !val.trim()) return null;
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  };

  const validTargetModes = new Set<BroadcastTargetMode>(['all', 'segment', 'specific_users']);
  const validSegments = new Set<BroadcastAudienceSegment>(
    BROADCAST_SEGMENT_OPTIONS.map((s) => s.id)
  );

  const rawTargetMode = raw?.target_mode;
  const targetMode: BroadcastTargetMode = validTargetModes.has(rawTargetMode)
    ? rawTargetMode
    : 'all';

  const rawConfig = raw?.target_config && typeof raw.target_config === 'object' ? raw.target_config : {};
  const targetConfig: BroadcastTargetConfig = {};
  if (targetMode === 'segment') {
    targetConfig.segment = validSegments.has(rawConfig.segment)
      ? rawConfig.segment
      : 'telegram_linked';
  } else if (targetMode === 'specific_users') {
    const rawIds: unknown[] = Array.isArray(rawConfig.userIds) ? rawConfig.userIds : [];
    const seen = new Set<string>();
    const cleanIds: string[] = [];
    for (const entry of rawIds) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim().slice(0, 64);
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          cleanIds.push(trimmed);
          if (cleanIds.length >= 200) break;
        }
      }
    }
    targetConfig.userIds = cleanIds;
  }

  return {
    title:
      typeof raw?.title === 'string' && raw.title.trim()
        ? raw.title.trim().slice(0, 120)
        : 'Announcement',
    is_active: Boolean(raw?.is_active),
    show_frequency: freq,
    canvas_width: canvasWidth,
    canvas_height: canvasHeight,
    background,
    elements,
    backdrop_style: backdrop,
    border_color: sanitizeCssColor(raw?.border_color, 'rgba(56,189,248,0.35)'),
    border_radius: Math.round(clamp(raw?.border_radius, 0, 48, 24)),
    target_mode: targetMode,
    target_config: targetConfig,
    starts_at: parseDateIso(raw?.starts_at),
    expires_at: parseDateIso(raw?.expires_at),
  };
}

/**
 * Hydrates `target_mode` and `target_config` from top-level columns or the
 * backwards-compatible `background.__targeting` JSON fallback, keeping editor and
 * delivery filters consistent whether or not SQL schema migrations ran yet.
 */
export function hydrateBroadcastTargeting(raw: PopupBroadcast): PopupBroadcast {
  const validModes = new Set<BroadcastTargetMode>(['all', 'segment', 'specific_users']);
  const bgObj = (raw?.background || {}) as CanvasBackground & {
    __targeting?: {
      target_mode?: BroadcastTargetMode;
      target_config?: BroadcastTargetConfig;
    };
  };

  let targetMode: BroadcastTargetMode = 'all';
  let targetConfig: BroadcastTargetConfig = {};

  if (raw?.target_mode && validModes.has(raw.target_mode)) {
    targetMode = raw.target_mode;
    targetConfig = raw.target_config || {};
  } else if (bgObj?.__targeting?.target_mode && validModes.has(bgObj.__targeting.target_mode)) {
    targetMode = bgObj.__targeting.target_mode;
    targetConfig = bgObj.__targeting.target_config || {};
  }

  return {
    ...raw,
    target_mode: targetMode,
    target_config: targetConfig,
  };
}

/**
 * Strips owner targeting lists and internal `__targeting` metadata before sending
 * active popups down to end-user browsers.
 */
export function stripBroadcastPrivateTargeting(broadcast: PopupBroadcast): PopupBroadcast {
  const bgCopy = { ...(broadcast.background || {}) } as CanvasBackground & {
    __targeting?: unknown;
  };
  delete bgCopy.__targeting;
  const copy: PopupBroadcast = {
    ...broadcast,
    background: bgCopy,
  };
  delete copy.target_config;
  delete copy.target_mode;
  return copy;
}

/**
 * Evaluates whether a given authenticated viewer matches a broadcast's configured
 * audience target (`all`, `segment`, or `specific_users`).
 */
export function doesUserMatchBroadcastTarget(
  broadcast: Pick<PopupBroadcast, 'target_mode' | 'target_config' | 'background'>,
  viewer: BroadcastViewerContext
): boolean {
  const hydrated = hydrateBroadcastTargeting(broadcast as PopupBroadcast);
  const mode = hydrated.target_mode ?? 'all';
  const cfg = hydrated.target_config ?? {};

  if (mode === 'all') return true;

  if (mode === 'specific_users') {
    const ids = Array.isArray(cfg.userIds) ? cfg.userIds : [];
    return ids.includes(viewer.id);
  }

  // Segment-based targeting
  const nowMs = viewer.nowMs ?? Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const provider = String(viewer.provider || 'email').toLowerCase();
  const isGoogle =
    provider === 'google' ||
    Boolean(viewer.providers?.some((p) => String(p).toLowerCase() === 'google'));

  switch (cfg.segment) {
    case 'telegram_linked':
      return Boolean(viewer.hasTelegram);
    case 'no_telegram':
      return !viewer.hasTelegram;
    case 'google_oauth':
      return isGoogle;
    case 'email_password':
      return !isGoogle;
    case 'verified_users':
      return Boolean(viewer.isVerified || isGoogle);
    case 'unverified_users':
      return !(viewer.isVerified || isGoogle);
    case 'new_users_7d': {
      const createdMs = viewer.createdAt ? Date.parse(viewer.createdAt) : NaN;
      return Number.isFinite(createdMs) && nowMs - createdMs <= sevenDaysMs;
    }
    case 'active_users_7d': {
      const signMs = viewer.lastSignInAt ? Date.parse(viewer.lastSignInAt) : NaN;
      return Number.isFinite(signMs) && nowMs - signMs <= sevenDaysMs;
    }
    default:
      return false;
  }
}

/**
 * Determines whether an active popup broadcast should currently be shown to a user
 * based on active flag, optional schedule bounds, and prior dismissal timestamp.
 */
export function shouldDisplayBroadcast(
  broadcast: Pick<PopupBroadcast, 'is_active' | 'show_frequency' | 'starts_at' | 'expires_at'>,
  dismissedAtIso: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!broadcast?.is_active) return false;

  if (broadcast.starts_at) {
    const startMs = Date.parse(broadcast.starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }

  if (broadcast.expires_at) {
    const expMs = Date.parse(broadcast.expires_at);
    if (Number.isFinite(expMs) && nowMs > expMs) return false;
  }

  if (!dismissedAtIso) return true;

  if (broadcast.show_frequency === 'always') return true;
  if (broadcast.show_frequency === 'once') return false;

  // 'daily' frequency: show again after 24 hours have elapsed
  const dismissedMs = Date.parse(dismissedAtIso);
  if (!Number.isFinite(dismissedMs)) return true;
  return nowMs - dismissedMs >= 24 * 60 * 60 * 1000;
}
