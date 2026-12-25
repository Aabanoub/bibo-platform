import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';

export const runtime = 'edge';

/** Verifies the caller has an authenticated Supabase session on Edge runtime. */
async function requireEdgeUser(request: NextRequest): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || url.includes('placeholder')) return false;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll() {},
    },
  });

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return Boolean(user);
  } catch {
    return false;
  }
}

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, no-transform',
  Pragma: 'no-cache',
  Expires: '0',
};

// Pre-generate two 64KB blocks of incompressible random bytes once per Edge isolate.
// Using two independent 64KB blocks rotated with XOR prevents gzip/brotli from inflating speeds.
let blockA: Uint8Array | null = null;
let blockB: Uint8Array | null = null;

/**
 * Lazily generates and caches two 64 KB blocks of cryptographically random bytes for download speed tests.
 *
 * Reusing two pre-filled random blocks avoids per-chunk RNG overhead while preventing HTTP
 * compression (gzip/brotli) from artificially inflating measured throughput.
 *
 * @returns A tuple `[blockA, blockB]` of 65,536-byte `Uint8Array` buffers.
 */
function getRandomBlocks(): [Uint8Array, Uint8Array] {
  if (!blockA || !blockB) {
    blockA = new Uint8Array(65536);
    blockB = new Uint8Array(65536);
    crypto.getRandomValues(blockA);
    crypto.getRandomValues(blockB);
  }
  return [blockA, blockB];
}

/**
 * Handles `GET /api/speed` for latency (`mode=ping`) and download throughput (`mode=download`) testing.
 *
 * - In `ping` mode (default): returns `{ ok: true, ts }` with strict no-cache headers.
 * - In download mode: streams `size` bytes (default 4 MB, clamped between 256 KB and 16 MB) of
 *   incompressible pseudo-random binary chunks using a `ReadableStream`.
 *
 * @param request - Incoming Edge `NextRequest` with optional `mode` and `size` query parameters.
 * @returns JSON ping response or binary `application/octet-stream` response with `NO_CACHE_HEADERS`.
 */
export async function GET(request: NextRequest) {
  if (!(await requireEdgeUser(request))) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_CACHE_HEADERS }
    );
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('mode') || 'ping';

  if (mode === 'ping') {
    return NextResponse.json(
      { ok: true, ts: Date.now() },
      { status: 200, headers: NO_CACHE_HEADERS }
    );
  }

  // Download test stream (default 4MB, clamped between 256KB and 16MB)
  const rawSize = Number(searchParams.get('size') || 4 * 1024 * 1024);
  const totalBytes = Math.max(256 * 1024, Math.min(16 * 1024 * 1024, Number.isFinite(rawSize) ? rawSize : 4 * 1024 * 1024));
  const [a, b] = getRandomBlocks();

  let sentBytes = 0;
  let chunkIndex = 0;

  const stream = new ReadableStream({
    /**
     * Streams the next slice of random bytes into `controller` until `totalBytes` have been sent.
     *
     * Alternates between cached blocks `a` and `b` and mutates the leading bytes per chunk
     * so consecutive chunks remain unique and incompressible.
     *
     * @param controller - Web `ReadableStreamDefaultController` pulling chunks on demand.
     */
    pull(controller) {
      if (sentBytes >= totalBytes) {
        controller.close();
        return;
      }

      const remaining = totalBytes - sentBytes;
      const source = chunkIndex % 2 === 0 ? a : b;
      const chunkSize = Math.min(source.byteLength, remaining);

      // Copy a slice and tweak first 4 bytes per chunk so consecutive chunks are distinct
      const out = source.slice(0, chunkSize);
      out[0] = (out[0] + chunkIndex) & 0xff;
      out[1] = (out[1] ^ (chunkIndex >> 3)) & 0xff;

      controller.enqueue(out);
      sentBytes += chunkSize;
      chunkIndex += 1;
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: {
      ...NO_CACHE_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(totalBytes),
      'Content-Encoding': 'identity',
    },
  });
}

/**
 * Handles `POST /api/speed` for upload speed testing by draining the incoming request body and counting bytes.
 *
 * Reads the request stream chunk-by-chunk (or via `arrayBuffer()` if `request.body` is null)
 * without persisting any data, then returns the total byte count and server timestamp.
 *
 * @param request - Incoming Edge `NextRequest` carrying the uploaded binary payload.
 * @returns JSON `{ ok: true, receivedBytes, ts }`, or `400` `{ ok: false, error }` if the stream aborts.
 */
export async function POST(request: NextRequest) {
  if (!(await requireEdgeUser(request))) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_CACHE_HEADERS }
    );
  }

  const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
  let receivedBytes = 0;

  try {
    if (request.body) {
      const reader = request.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          receivedBytes += value.byteLength;
          if (receivedBytes > MAX_UPLOAD_BYTES) {
            await reader.cancel().catch(() => {});
            return NextResponse.json(
              { ok: false, error: 'Upload probe exceeds 20 MB limit' },
              { status: 413, headers: NO_CACHE_HEADERS }
            );
          }
        }
      }
    } else {
      const buf = await request.arrayBuffer();
      receivedBytes = buf.byteLength;
      if (receivedBytes > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { ok: false, error: 'Upload probe exceeds 20 MB limit' },
          { status: 413, headers: NO_CACHE_HEADERS }
        );
      }
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Upload stream aborted' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, receivedBytes, ts: Date.now() },
    { status: 200, headers: NO_CACHE_HEADERS }
  );
}
