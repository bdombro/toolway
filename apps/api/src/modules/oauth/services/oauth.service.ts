import { auth, validateAuthorizationResponseIssuer } from "@modelcontextprotocol/client";
import {
  attempt,
  callbackUrl,
  fail,
  type McpRemoteConfig,
  type OAuthStartView,
  ok,
  type Result,
} from "@toolway/shared";
import { env } from "@/config/env";
import { connectSource } from "@/modules/connectors/services/connection.service";
import { completeGoogleLogin, startGoogleLogin } from "@/modules/google/services/google-auth.service";
import { createOAuthFetch, createOAuthProvider } from "@/modules/oauth/providers/oauth-client.provider";
import { consumeOAuthAttempt, findOAuthAttempt } from "@/modules/oauth/repositories/oauth-attempt.repository";
import { findSource, markConnected, updateOAuth } from "@/modules/sources/repositories/source.repository";
import type { Source, SourceKey } from "@/modules/sources/types/source.types";

const REDIRECT_REFUSED = /redirect[\s_-]?ur[il]/i;
const exchanging = new Set<string>();

/** Provider response and request path for a direct OAuth callback. */
type OAuthLoginCallback = {
  /** Opaque state returned by the provider. */
  attemptId?: string;
  /** Path that received the callback, without its query string. */
  callbackPath: string;
  /** Authorization code returned on success. */
  code?: string;
  /** Authorization-server issuer returned in the callback. */
  issuer?: string;
  /** Provider rejection text, when the authorization request failed. */
  providerError?: string;
};

const startMcpLogin = async (
  key: SourceKey,
  source: Source,
  config: McpRemoteConfig,
): Promise<Result<OAuthStartView>> => {
  const cleared = updateOAuth(
    key,
    source.oauth.imported ? { tokens: undefined, client: undefined, imported: undefined } : { tokens: undefined },
  );
  if (cleared.error) return cleared;

  let authorizationUrl: string | null = null;
  const result = await attempt(
    () =>
      auth(
        createOAuthProvider(key, (url) => {
          authorizationUrl = url.toString();
        }),
        { serverUrl: config.url, fetchFn: createOAuthFetch(key) },
      ),
    "OAUTH_FAILED",
  );
  if (result.error && REDIRECT_REFUSED.test(result.error.message)) {
    return fail(
      "OAUTH_FAILED",
      `${key.name} rejected the OAuth callback URL. Register ${callbackUrl(env.TOOLWAY_URL, config.callbackPath)} with the provider and configure the client under "Use my own OAuth client".`,
    );
  }
  if (result.error && /HTTP 403/.test(result.error.message)) {
    return fail(
      "OAUTH_FAILED",
      'MCP client refused: this host only allows known clients. Configure an approved client ID and callback URL under "Use my own OAuth client".',
    );
  }
  return result.error ? result : ok({ authorizationUrl });
};

/** Starts direct OAuth for a source, or connects immediately if no redirect is needed. */
export const startLogin = async (key: SourceKey): Promise<Result<OAuthStartView>> => {
  const source = findSource(key);
  if (source.error) return source;
  const { config } = source.data;
  if (config.kind !== "mcp" && config.kind !== "google") return fail("OAUTH_UNSUPPORTED");
  const started =
    config.kind === "google" ? startGoogleLogin(key, config) : await startMcpLogin(key, source.data, config);
  if (started.error) return started;
  if (!started.data.authorizationUrl) await connectSource(key);
  return ok({ authorizationUrl: started.data.authorizationUrl });
};

/** Validates the callback and completes one saved authorization attempt. */
export const completeLogin = async (key: SourceKey, callback: OAuthLoginCallback): Promise<Result<null>> => {
  const { attemptId, callbackPath, code, issuer, providerError } = callback;
  if (!attemptId) return fail("INVALID_INPUT", "Missing OAuth state. Start sign-in again.");

  const now = Date.now();
  const found = findOAuthAttempt(attemptId, now);
  if (found.error) return found;
  // Use the epoch as a second cutoff to identify expired rows without accepting them.
  const stored = found.data ? found : findOAuthAttempt(attemptId, now, now);
  if (stored.error) return stored;
  const saved = stored.data;
  if (!saved) return fail("INVALID_INPUT", "Unknown OAuth state. Start sign-in again.");
  if (saved.organizationId !== key.organizationId || saved.sourceName !== key.name) {
    return fail("INVALID_INPUT", "OAuth state does not match the source.");
  }
  if (new URL(saved.redirectUri).pathname !== callbackPath) {
    return fail("INVALID_INPUT", "OAuth callback path does not match the saved redirect URI.");
  }
  if (exchanging.has(attemptId)) return fail("INVALID_INPUT", "OAuth sign-in is already being completed.");
  if (!found.data) {
    const removed = consumeOAuthAttempt(attemptId, now, now);
    return removed.error ? removed : fail("INVALID_INPUT", "OAuth state expired. Start sign-in again.");
  }

  // Keep duplicate callbacks out while the attempt is still needed for the provider exchange.
  exchanging.add(attemptId);
  try {
    const exchanged = await attempt(async (): Promise<Result<null>> => {
      const source = findSource(key);
      if (source.error) return source;
      const { config } = source.data;
      const provider = config.kind === "mcp" ? createOAuthProvider(key, undefined, saved) : undefined;
      if (providerError !== undefined) {
        const metadata = (await provider?.discoveryState?.())?.authorizationServerMetadata;
        validateAuthorizationResponseIssuer({
          iss: issuer,
          expectedIssuer: metadata?.issuer,
          issParameterSupported: metadata?.authorization_response_iss_parameter_supported === true,
        });
        return fail(
          "OAUTH_FAILED",
          `Provider rejected OAuth authorization: ${providerError}. Check the local OAuth client and its registered callback URL (${saved.redirectUri}).`,
        );
      }
      if (!code) return fail("INVALID_INPUT", "Missing OAuth authorization code.");
      if (config.kind === "google") return completeGoogleLogin(key, code, saved);
      if (config.kind !== "mcp" || !provider) return fail("OAUTH_UNSUPPORTED");
      const status = await auth(provider, {
        serverUrl: config.url,
        authorizationCode: code,
        iss: issuer,
        fetchFn: createOAuthFetch(key),
      });
      return status === "AUTHORIZED"
        ? ok(null)
        : fail("OAUTH_FAILED", "OAuth token exchange did not authorize the source.");
    }, "OAUTH_FAILED");
    const consumed = consumeOAuthAttempt(attemptId, now);
    if (consumed.error) return consumed;
    if (!consumed.data) return fail("INVALID_INPUT", "OAuth state is no longer available. Start sign-in again.");
    if (exchanged.error) return fail("OAUTH_FAILED", `OAuth token exchange failed: ${exchanged.error.message}`);
    if (exchanged.data.error) return exchanged.data;
  } finally {
    exchanging.delete(attemptId);
  }
  const connected = await connectSource(key);
  if (connected.error) return connected;
  const marked = markConnected(key);
  return marked.error ? marked : ok(null);
};
