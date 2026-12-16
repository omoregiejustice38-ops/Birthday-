import type { ServerRuntimeConfig } from '../config/runtimeConfig.ts';
import {
  DomainOperationError,
  ResourceNotFoundError,
  ServiceConfigurationError,
} from '../services/supabaseAdminStore.ts';

export const DEFAULT_MAX_JSON_BODY_BYTES = 32 * 1024;
const textEncoder = new TextEncoder();

export function jsonApiResponse(
  value: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(value), {
    status,
    headers,
  });
}

export function mapDomainErrorToResponse(err: unknown): Response {
  if (err instanceof ServiceConfigurationError) {
    return jsonApiResponse({ ok: false, error: err.message }, 503);
  }
  if (err instanceof ResourceNotFoundError) {
    return jsonApiResponse({ ok: false, error: err.message }, 404);
  }
  if (err instanceof DomainOperationError) {
    return jsonApiResponse({ ok: false, error: err.message }, err.statusCode);
  }
  return jsonApiResponse({ ok: false, error: 'Unexpected server error.' }, 500);
}

export async function parseJsonBodyWithLimit(
  request: Request,
  maxBytes = DEFAULT_MAX_JSON_BODY_BYTES
): Promise<
  | { ok: true; body: unknown }
  | { ok: false; status: number; error: string }
> {
  const method = request.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return { ok: true, body: undefined };
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: 'Request body exceeds the 32 KB size limit.',
      };
    }
  }

  const rawText = await request.text();
  if (!rawText) {
    return { ok: true, body: {} };
  }

  const byteLength = textEncoder.encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: 'Request body exceeds the 32 KB size limit.',
    };
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.includes('application/json')) {
    return {
      ok: false,
      status: 415,
      error: 'Unsupported Content-Type. Expected application/json.',
    };
  }

  try {
    const parsed = JSON.parse(rawText);
    return { ok: true, body: parsed };
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Malformed JSON request body.',
    };
  }
}

export function getTrustedClientIp(
  request: Request,
  fallbackIp?: string
): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) {
    return cfIp;
  }
  if (fallbackIp && fallbackIp.trim()) {
    return fallbackIp.trim();
  }
  return 'unknown';
}

function getAllowedCorsOrigin(
  request: Request,
  config: ServerRuntimeConfig
): string | null {
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return null;

  try {
    const originUrl = new URL(origin);
    const reqUrl = new URL(request.url);
    if (originUrl.origin === reqUrl.origin) {
      return originUrl.origin;
    }
    if (config.appUrl) {
      try {
        if (new URL(config.appUrl).origin === originUrl.origin) {
          return originUrl.origin;
        }
      } catch {
        // Ignore invalid APP_URL formatting
      }
    }
    if (config.corsAllowedOrigins.includes(originUrl.origin)) {
      return originUrl.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function handleCorsPreflight(
  request: Request,
  config: ServerRuntimeConfig
): Response {
  const originHeader = request.headers.get('origin')?.trim();
  const allowedOrigin = getAllowedCorsOrigin(request, config);
  if (originHeader && !allowedOrigin) {
    return jsonApiResponse(
      { ok: false, error: 'Cross-origin request forbidden.' },
      403,
      { Vary: 'Origin' }
    );
  }

  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  });

  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, DELETE, OPTIONS'
    );
    headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
    headers.set('Access-Control-Max-Age', '600');
  }

  return new Response(null, { status: 204, headers });
}

export function withApiSecurityHeaders(
  request: Request,
  response: Response,
  config: ServerRuntimeConfig
): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store');
  }
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  const allowedOrigin = getAllowedCorsOrigin(request, config);
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Vary', 'Origin');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function withAssetSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
