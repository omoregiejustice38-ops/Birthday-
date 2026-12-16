import type { WorkerEnvBindings } from './server/config/runtimeConfig.ts';
import { AdminAuthState } from './server/durableObjects/AdminAuthState.ts';
import {
  jsonApiResponse,
  withAssetSecurityHeaders,
} from './server/http/responseUtils.ts';
import {
  handleWorkerApiRequest,
  type WorkerApiOverrides,
} from './server/worker/apiHandler.ts';

export { AdminAuthState };

export function createWorkerFetchHandler(overrides?: WorkerApiOverrides) {
  return {
    async fetch(request: Request, env: WorkerEnvBindings): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return handleWorkerApiRequest(request, env, overrides);
      }

      if (!env.ASSETS) {
        return jsonApiResponse(
          { ok: false, error: 'Static asset binding is unavailable.' },
          503
        );
      }

      const assetResponse = await env.ASSETS.fetch(request);
      return withAssetSecurityHeaders(assetResponse);
    },
  };
}

export default createWorkerFetchHandler();
