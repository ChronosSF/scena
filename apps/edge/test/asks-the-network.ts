// A Worker that asks the network for one address and says what came of it: the control for
// tools/verify-edge.ts, which shows that such a request reaches the watch that local.ts keeps on
// the Worker's requests, so that the edge Worker making none there means something.
export default {
  fetch: async (_request: Request, env: { TARGET: string }): Promise<Response> => {
    try {
      await fetch(env.TARGET);
      return new Response("answered");
    } catch (e) {
      return new Response(`refused: ${(e as Error).message}`);
    }
  },
};
