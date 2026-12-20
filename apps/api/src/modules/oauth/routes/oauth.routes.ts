import { type Context, Hono, type MiddlewareHandler } from "hono";
import { requireSession } from "@/modules/auth/middlewares/authenticate";
import { OAUTH_DONE_PATH } from "@/modules/oauth/constants/oauth.constants";
import { findOAuthAttempt, type OAuthAttempt } from "@/modules/oauth/repositories/oauth-attempt.repository";
import { completeLogin } from "@/modules/oauth/services/oauth.service";
import type { SessionEnv } from "@/shared/types/app.types";

/** Validates the callback's owner and forwards its OAuth response parameters. */
const finishCallback = async (c: Context<SessionEnv>, saved: OAuthAttempt): Promise<Response> => {
  const callbackPath = new URL(c.req.url).pathname;
  const organizationId = c.var.organizationId;
  if (saved.organizationId !== organizationId) {
    return c.text("OAuth state does not match the current organization.", 409);
  }
  if (new URL(saved.redirectUri).pathname !== callbackPath) {
    return c.text("OAuth callback path does not match the saved redirect URI.", 409);
  }

  const { error } = await completeLogin(
    { organizationId, name: saved.sourceName },
    {
      attemptId: saved.id,
      callbackPath,
      code: c.req.query("code"),
      issuer: c.req.query("iss"),
      providerError: c.req.query("error_description") ?? c.req.query("error"),
    },
  );
  const target = new URL(`${OAUTH_DONE_PATH}/${encodeURIComponent(saved.sourceName)}`, c.req.url);
  target.searchParams.set("oauth", "done");
  if (error) target.searchParams.set("oauth_error", error.message);
  return c.redirect(target.pathname + target.search);
};

/** Fixed callback mounted under the protected OAuth API prefix. */
export const oauthRoutes = new Hono<SessionEnv>().get("/callback", requireSession, async (c) => {
  const attemptId = c.req.query("state");
  if (!attemptId) return c.text("Missing OAuth state. Start sign-in again.", 400);

  const now = Date.now();
  const pending = findOAuthAttempt(attemptId, now);
  if (pending.error) return c.text("Could not read OAuth state.", 500);
  if (pending.data) return finishCallback(c, pending.data);

  const stored = findOAuthAttempt(attemptId, now, now);
  if (stored.error) return c.text("Could not read OAuth state.", 500);
  return c.text(
    stored.data ? "OAuth state expired. Start sign-in again." : "Unknown OAuth state. Start sign-in again.",
    400,
  );
});

/** Mount after protected API routes and the API 404, but before static and SPA fallback. */
export const oauthCallbackMiddleware: MiddlewareHandler<SessionEnv> = async (c, next) => {
  if (c.req.method !== "GET") return next();
  const attemptId = c.req.query("state");
  if (!attemptId) return next();

  const pending = findOAuthAttempt(attemptId);
  if (pending.error) return c.text("Could not read OAuth state.", 500);
  const saved = pending.data;
  if (!saved) return next();

  return requireSession(c, async () => {
    c.res = await finishCallback(c, saved);
  });
};
