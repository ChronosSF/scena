// The Worker's entry: workerd takes every export of this module for a handler, so it has one,
// and the handler itself, which tests call with stand-ins, is in worker.ts.
import { makeHandler, type Env, type Waits } from "./worker.ts";

declare global {
  // workerd's own cache, which every request of the zone shares
  interface CacheStorage { readonly default: Cache }
}

const handle = makeHandler();

export default {
  fetch: (request: Request, env: Env, ctx: Waits): Promise<Response> => handle(request, env, ctx, caches.default),
};
