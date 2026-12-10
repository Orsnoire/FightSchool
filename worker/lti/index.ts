import { deliverGrades, handleLti } from "./assignment";
const gameOrigin = "https://questacademy.bookwyrminteractive.studio";
type Env = Parameters<typeof handleLti>[1];
type Bindings = Env & { GAME: Fetcher; ASSETS: Fetcher };
function gameRequest(request: Request, env: Bindings) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const isRead = request.method === "GET" || request.method === "HEAD";
  if (
    (!isRead || request.headers.has("upgrade")) &&
    origin !== env.PUBLIC_ORIGIN
  )
    return Promise.resolve(
      new Response("Invalid game origin", { status: 403 }),
    );
  const headers = new Headers(request.headers);
  headers.delete("authorization");
  headers.delete("x-questacademy-internal");
  if (origin === env.PUBLIC_ORIGIN) headers.set("origin", gameOrigin);
  return env.GAME.fetch(
    new Request(gameOrigin + url.pathname + url.search, {
      method: request.method,
      headers,
      body: isRead ? undefined : request.body,
      redirect: "manual",
    }),
  );
}
export default {
  async fetch(request: Request, env: Bindings) {
    const u = new URL(request.url);
    if (u.origin !== env.PUBLIC_ORIGIN)
      return new Response("Unknown host", { status: 404 });
    if (u.pathname.startsWith("/api/lti/"))
      return handleLti(request, env, (r) => gameRequest(r, env));
    if (
      u.pathname.startsWith("/api/") ||
      u.pathname === "/ws" ||
      u.pathname.startsWith("/objects/")
    )
      return gameRequest(request, env);
    return env.ASSETS.fetch(request);
  },
  async scheduled(_: unknown, env: Bindings) {
    await deliverGrades(env);
  },
};
