/**
 * Photo Enhancer Web Worker script, types, and preset profiles.
 * Extracted from the Photo Enhancer Studio page so the heavy inline worker
 * string and preset definitions live cleanly outside the React view layer.
 */

export type PresetMode =
  | 'auto'
  | 'portrait'
  | 'document'
  | 'landscape'
  | 'night'
  | 'ecommerce'
  | 'depixelate'
  | 'custom';

export type ViewMode = 'split' | 'sideBySide' | 'single';

export interface AdjustmentSettings {
  // 5-Point Lighting & Dynamic Range
  exposure: number; // -50 to 50
  contrast: number; // -50 to 50
  highlights: number; // -50 to 50 (recover bright blowouts)
  shadows: number; // -50 to 50 (lift dark areas)
  whites: number; // -50 to 50
  blacks: number; // -50 to 50

  // Detail & Clarity
  sharpness: number; // 0 to 100
  clarity: number; // 0 to 100
  dehaze: number; // 0 to 100
  denoise: number; // 0 to 100
  depixelate: number; // 0 to 100 (Anti-pixelation & block smoothing)

  // Color & White Balance
  temperature: number; // -50 to 50 (cool / warm)
  tint: number; // -50 to 50 (green / magenta)
  vibrance: number; // -50 to 50
  saturation: number; // -50 to 50

  // Super-Resolution
  upscale: 1 | 2 | 4;
}

export const DEFAULT_SETTINGS: AdjustmentSettings = {
  exposure: 4,
  contrast: 14,
  highlights: -10,
  shadows: 20,
  whites: 8,
  blacks: -6,

  sharpness: 35,
  clarity: 30,
  dehaze: 15,
  denoise: 18,
  depixelate: 0,

  temperature: 2,
  tint: 0,
  vibrance: 22,
  saturation: 8,

  upscale: 2,
};

export const PRESET_CONFIGS: Record<PresetMode, AdjustmentSettings> = {
  auto: {
    exposure: 5,
    contrast: 15,
    highlights: -12,
    shadows: 24,
    whites: 10,
    blacks: -8,
    sharpness: 42,
    clarity: 35,
    dehaze: 18,
    denoise: 20,
    depixelate: 0,
    temperature: 2,
    tint: 0,
    vibrance: 24,
    saturation: 10,
    upscale: 2,
  },
  portrait: {
    exposure: 8,
    contrast: 8,
    highlights: -18,
    shadows: 18,
    whites: 6,
    blacks: -4,
    sharpness: 24,
    clarity: 16,
    dehaze: 8,
    denoise: 38,
    depixelate: 0,
    temperature: 6,
    tint: -2,
    vibrance: 16,
    saturation: 4,
    upscale: 2,
  },
  document: {
    exposure: 14,
    contrast: 45,
    highlights: 25,
    shadows: -15,
    whites: 35,
    blacks: -28,
    sharpness: 80,
    clarity: 75,
    dehaze: 30,
    denoise: 12,
    depixelate: 0,
    temperature: -4,
    tint: 0,
    vibrance: -20,
    saturation: -25,
    upscale: 2,
  },
  landscape: {
    exposure: 3,
    contrast: 24,
    highlights: -25,
    shadows: 32,
    whites: 14,
    blacks: -12,
    sharpness: 55,
    clarity: 48,
    dehaze: 28,
    denoise: 12,
    depixelate: 0,
    temperature: 4,
    tint: 2,
    vibrance: 38,
    saturation: 18,
    upscale: 2,
  },
  night: {
    exposure: 16,
    contrast: 18,
    highlights: -35,
    shadows: 40,
    whites: 8,
    blacks: -15,
    sharpness: 30,
    clarity: 25,
    dehaze: 20,
    denoise: 65,
    depixelate: 10,
    temperature: -5,
    tint: 0,
    vibrance: 15,
    saturation: 6,
    upscale: 2,
  },
  ecommerce: {
    exposure: 8,
    contrast: 20,
    highlights: -10,
    shadows: 15,
    whites: 25,
    blacks: -10,
    sharpness: 60,
    clarity: 45,
    dehaze: 15,
    denoise: 15,
    depixelate: 0,
    temperature: 0,
    tint: 0,
    vibrance: 18,
    saturation: 12,
    upscale: 2,
  },
  depixelate: {
    exposure: 6,
    contrast: 20,
    highlights: -12,
    shadows: 24,
    whites: 14,
    blacks: -8,
    sharpness: 30,
    clarity: 24,
    dehaze: 12,
    denoise: 35,
    depixelate: 75,
    temperature: 0,
    tint: 0,
    vibrance: 22,
    saturation: 10,
    upscale: 4,
  },
  custom: DEFAULT_SETTINGS,
};

export const MAX_PREVIEW_SIZE = 1280;

/** Web Worker source executed on a background thread for 0ms main-thread blocking. */
export const WORKER_SCRIPT = `
self.onmessage = function(e) {
  const { id, imgData, cfg } = e.data;
  const data = imgData.data;
  const len = data.length;
  const w = imgData.width;
  const h = imgData.height;

  // 1. Exposure & Dynamic Range (Highlights, Shadows, Whites, Blacks)
  const exposureMult = Math.pow(2, (cfg.exposure / 50) * 0.9);
  const contrastFactor = (259 * (cfg.contrast + 255)) / (255 * (259 - cfg.contrast));
  const highlightAdj = (cfg.highlights / 100) * 0.7;
  const shadowAdj = (cfg.shadows / 100) * 0.7;
  const whiteOffset = (cfg.whites / 100) * 45;
  const blackOffset = (cfg.blacks / 100) * 45;

  // Color Temp & Tint
  const tempR = 1 + (cfg.temperature / 100) * 0.35;
  const tempB = 1 - (cfg.temperature / 100) * 0.35;
  const tintG = 1 - (cfg.tint / 100) * 0.25;

  const vibranceFactor = cfg.vibrance / 100;
  const satFactor = 1 + cfg.saturation / 100;

  // Dehaze offset
  const dehazeBoost = (cfg.dehaze / 100) * 0.3;

  for (let i = 0; i < len; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // Exposure
    r *= exposureMult;
    g *= exposureMult;
    b *= exposureMult;

    // Luminance approximation
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Highlights compression / recovery
    if (lum > 128 && highlightAdj !== 0) {
      const highWeight = (lum - 128) / 127;
      const factor = 1 + highlightAdj * highWeight;
      r *= factor;
      g *= factor;
      b *= factor;
    }

    // Shadows lift
    if (lum < 128 && shadowAdj !== 0) {
      const shadowWeight = (128 - lum) / 128;
      const lift = shadowAdj * shadowWeight * 85;
      r += lift;
      g += lift;
      b += lift;
    }

    // Whites & Blacks
    if (lum > 180 && whiteOffset !== 0) {
      const wWeight = (lum - 180) / 75;
      r += whiteOffset * wWeight;
      g += whiteOffset * wWeight;
      b += whiteOffset * wWeight;
    }
    if (lum < 75 && blackOffset !== 0) {
      const bWeight = (75 - lum) / 75;
      r += blackOffset * bWeight;
      g += blackOffset * bWeight;
      b += blackOffset * bWeight;
    }

    // Contrast
    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    // White Balance
    r *= tempR;
    b *= tempB;
    g *= tintG;

    // Dehaze
    if (dehazeBoost > 0) {
      r = r * (1 + dehazeBoost) - dehazeBoost * 30;
      g = g * (1 + dehazeBoost) - dehazeBoost * 30;
      b = b * (1 + dehazeBoost) - dehazeBoost * 30;
    }

    // Vibrance & Saturation
    const max = Math.max(r, g, b);
    const avg = (r + g + b) / 3;
    const amt = ((Math.abs(max - avg) * 2) / 255) * vibranceFactor;
    if (r !== max) r += (max - r) * amt;
    if (g !== max) g += (max - g) * amt;
    if (b !== max) b += (max - b) * amt;

    if (satFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satFactor;
      g = gray + (g - gray) * satFactor;
      b = gray + (b - gray) * satFactor;
    }

    data[i] = Math.min(255, Math.max(0, r));
    data[i + 1] = Math.min(255, Math.max(0, g));
    data[i + 2] = Math.min(255, Math.max(0, b));
  }

  // 2. Bilateral Edge-Preserving Denoising Pass
  if (cfg.denoise > 5) {
    const denoiseFactor = (cfg.denoise / 100) * 0.65;
    const temp = new Uint8ClampedArray(data);
    const threshold = 34 * (1 - denoiseFactor * 0.35);

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = temp[idx + c];
          let sum = center;
          let count = 1;

          const top = temp[((y - 1) * w + x) * 4 + c];
          const btm = temp[((y + 1) * w + x) * 4 + c];
          const lft = temp[(y * w + (x - 1)) * 4 + c];
          const rgt = temp[(y * w + (x + 1)) * 4 + c];

          if (Math.abs(top - center) < threshold) { sum += top; count++; }
          if (Math.abs(btm - center) < threshold) { sum += btm; count++; }
          if (Math.abs(lft - center) < threshold) { sum += lft; count++; }
          if (Math.abs(rgt - center) < threshold) { sum += rgt; count++; }

          data[idx + c] = Math.round(center * (1 - denoiseFactor) + (sum / count) * denoiseFactor);
        }
      }
    }
  }

  // 2.5 De-Pixelate & Anti-Aliasing Pass (Directional Edge Interpolation for Blocky/Pixelated Images)
  if (cfg.depixelate > 5) {
    const depixFactor = cfg.depixelate / 100;
    const temp = new Uint8ClampedArray(data);
    const passes = cfg.depixelate > 45 ? 2 : 1;

    for (let p = 0; p < passes; p++) {
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;

          const top = (y - 1) * w + x;
          const btm = (y + 1) * w + x;
          const lft = y * w + (x - 1);
          const rgt = y * w + (x + 1);
          const tl = (y - 1) * w + (x - 1);
          const tr = (y - 1) * w + (x + 1);
          const bl = (y + 1) * w + (x - 1);
          const br = (y + 1) * w + (x + 1);

          for (let c = 0; c < 3; c++) {
            const centerVal = temp[idx + c];

            // Measure directional gradients to detect jagged staircasing and block boundaries
            const d1Diff = Math.abs(temp[tl * 4 + c] - temp[br * 4 + c]);
            const d2Diff = Math.abs(temp[tr * 4 + c] - temp[bl * 4 + c]);
            const hDiff = Math.abs(temp[lft * 4 + c] - temp[rgt * 4 + c]);
            const vDiff = Math.abs(temp[top * 4 + c] - temp[btm * 4 + c]);

            let smoothed = centerVal;
            // Interpolate along the edge tangent to round off square pixel steps
            if (d1Diff < d2Diff && d1Diff < hDiff && d1Diff < vDiff) {
              smoothed = (temp[tl * 4 + c] + temp[br * 4 + c] + centerVal * 2) * 0.25;
            } else if (d2Diff < d1Diff && d2Diff < hDiff && d2Diff < vDiff) {
              smoothed = (temp[tr * 4 + c] + temp[bl * 4 + c] + centerVal * 2) * 0.25;
            } else {
              smoothed = (
                temp[top * 4 + c] +
                temp[btm * 4 + c] +
                temp[lft * 4 + c] +
                temp[rgt * 4 + c] +
                centerVal * 4
              ) * 0.125;
            }

            data[idx + c] = Math.round(
              centerVal * (1 - depixFactor * 0.85) + smoothed * (depixFactor * 0.85)
            );
          }
        }
      }
      if (p < passes - 1) {
        temp.set(data);
      }
    }
  }

  // 3. Adaptive Unsharp Masking & Clarity
  if (cfg.sharpness > 0 || cfg.clarity > 0) {
    const sharpWeight = (cfg.sharpness / 100) * 0.95 + (cfg.clarity / 100) * 0.55;
    if (sharpWeight > 0.05) {
      const srcPixels = new Uint8ClampedArray(data);
      const centerWeight = 1 + 4 * sharpWeight;
      const edgeWeight = -sharpWeight;

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) {
            const top = ((y - 1) * w + x) * 4 + c;
            const btm = ((y + 1) * w + x) * 4 + c;
            const lft = (y * w + (x - 1)) * 4 + c;
            const rgt = (y * w + (x + 1)) * 4 + c;

            const val =
              srcPixels[idx + c] * centerWeight +
              (srcPixels[top] + srcPixels[btm] + srcPixels[lft] + srcPixels[rgt]) * edgeWeight;

            data[idx + c] = Math.min(255, Math.max(0, val));
          }
        }
      }
    }
  }

  // 4. Compute 256-bin RGB & Luminance Histogram for live display
  const histR = new Array(256).fill(0);
  const histG = new Array(256).fill(0);
  const histB = new Array(256).fill(0);
  const histLum = new Array(256).fill(0);

  // Subsample every 4th pixel for instant histogram calculation
  for (let i = 0; i < len; i += 16) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b));
    histR[r]++;
    histG[g]++;
    histB[b]++;
    histLum[lum]++;
  }

  self.postMessage(
    {
      id,
      imgData,
      histogram: { r: histR, g: histG, b: histB, lum: histLum },
    },
    [imgData.data.buffer]
  );
};
`;
