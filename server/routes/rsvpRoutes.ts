import { Router } from 'express';
import {
  dispatchRsvpFetchRequest,
  type RsvpStoreContract,
} from '../handlers/rsvpHandlers.ts';
import { defaultRsvpAdminStore } from '../services/supabaseAdminStore.ts';
import {
  buildWebRequestFromExpress,
  sendWebResponseToExpress,
} from './expressBridge.ts';

export type { RsvpStoreContract };

export function createRsvpRouter(
  store: RsvpStoreContract = defaultRsvpAdminStore
): Router {
  const router = Router();

  router.use(async (req, res) => {
    const { request, subPath } = buildWebRequestFromExpress(req, '/api/rsvp');
    const webResponse = await dispatchRsvpFetchRequest(
      request,
      subPath,
      req.body,
      store
    );
    await sendWebResponseToExpress(res, webResponse);
  });

  return router;
}
