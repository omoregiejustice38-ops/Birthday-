export type NextFunction = () => void | Promise<void>;

export interface WorkerRequest {
  method: string;
  path: string;
  originalUrl: string;
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Headers;
  body: any;
  ip: string;
  socket: { remoteAddress?: string };
  [key: string]: any;
}

export interface Response {
  status(code: number): Response;
  json(value: unknown): Response;
  setHeader(name: string, value: string): Response;
  statusCode: number;
  headers: Headers;
  ended: boolean;
  toResponse(): globalThis.Response;
}

type Handler = (req: any, res: Response, next: NextFunction) => unknown;
type Route = { method: string | '*'; pattern: string; handlers: Handler[]; regex: RegExp; keys: string[] };

function compile(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const parts = pattern.split('/').map((part) => {
    if (part.startsWith(':')) {
      keys.push(part.slice(1));
      return '([^/]+)';
    }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return { regex: new RegExp('^' + parts.join('/') + '/?$'), keys };
}

class WorkerResponse implements Response {
  statusCode = 200;
  headers = new Headers();
  ended = false;
  private payload: BodyInit | null = null;

  status(code: number): Response { this.statusCode = code; return this; }
  setHeader(name: string, value: string): Response { this.headers.set(name, value); return this; }
  json(value: unknown): Response {
    this.headers.set('Content-Type', 'application/json; charset=utf-8');
    this.payload = JSON.stringify(value);
    this.ended = true;
    return this;
  }
  toResponse(): globalThis.Response {
    return new globalThis.Response(this.payload, { status: this.statusCode, headers: this.headers });
  }
}

export class WorkerRouter {
  private routes: Route[] = [];

  use(handler: Handler): this;
  use(path: string, handler: Handler): this;
  use(pathOrHandler: string | Handler, maybeHandler?: Handler): this {
    const path = typeof pathOrHandler === 'string' ? pathOrHandler : '*';
    const handler = typeof pathOrHandler === 'function' ? pathOrHandler : maybeHandler!;
    const compiled = compile(path === '*' ? '/' : path);
    this.routes.push({ method: '*', pattern: path, handlers: [handler], regex: compiled.regex, keys: compiled.keys });
    return this;
  }

  private add(method: string, path: string, handlers: Handler[]): this {
    const compiled = compile(path);
    this.routes.push({ method, pattern: path, handlers, ...compiled });
    return this;
  }
  get(path: string, ...handlers: Handler[]): this { return this.add('GET', path, handlers); }
  post(path: string, ...handlers: Handler[]): this { return this.add('POST', path, handlers); }
  patch(path: string, ...handlers: Handler[]): this { return this.add('PATCH', path, handlers); }
  delete(path: string, ...handlers: Handler[]): this { return this.add('DELETE', path, handlers); }

  async fetch(request: Request, prefix: string, body: unknown): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) || '/' : url.pathname;
    const response = new WorkerResponse();
    const req: WorkerRequest = {
      method: request.method.toUpperCase(), path, originalUrl: url.pathname + url.search,
      params: {}, query: Object.fromEntries(url.searchParams.entries()),
      headers: request.headers, body, ip: request.headers.get('CF-Connecting-IP') || 'unknown',
      socket: { remoteAddress: request.headers.get('CF-Connecting-IP') || undefined },
    };

    const matching = this.routes.filter((route) => {
      if (route.method === '*') return route.pattern === '*' || path === route.pattern || path.startsWith(route.pattern.replace(/\/$/, '') + '/');
      return route.method === req.method && route.regex.test(path);
    });

    const runHandlers = async (handlers: Handler[], index = 0): Promise<void> => {
      if (index >= handlers.length || response.ended) return;
      let nextCalled = false;
      await handlers[index](req, response, async () => {
        nextCalled = true;
        await runHandlers(handlers, index + 1);
      });
      if (!nextCalled && index + 1 < handlers.length && !response.ended) return;
    };

    for (const route of matching) {
      if (route.method !== '*') {
        const match = path.match(route.regex);
        if (match) route.keys.forEach((key, i) => req.params[key] = decodeURIComponent(match[i + 1]));
      }
      await runHandlers(route.handlers);
      if (response.ended) break;
    }
    if (!response.ended) response.status(404).json({ ok: false, error: 'Not found.' });
    return response;
  }
}
export type Router = WorkerRouter;
export type Request = WorkerRequest;
export function Router(): WorkerRouter { return new WorkerRouter(); }
