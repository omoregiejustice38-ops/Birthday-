import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';

export function buildWebRequestFromExpress(
  req: ExpressRequest,
  mountPrefix: string
): { request: Request; subPath: string } {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || 'localhost:3000';
  const originalUrl = req.originalUrl || `${mountPrefix}${req.url || '/'}`;
  const fullUrl = new URL(originalUrl, `${protocol}://${host}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      headers.set(key, value.join(', '));
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  const request = new Request(fullUrl.toString(), {
    method: req.method,
    headers,
  });

  const subPath = req.path || '/';
  return { request, subPath };
}

export async function sendWebResponseToExpress(
  res: ExpressResponse,
  webResponse: Response
): Promise<void> {
  res.status(webResponse.status);
  webResponse.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const text = await webResponse.text();
  res.send(text);
}
