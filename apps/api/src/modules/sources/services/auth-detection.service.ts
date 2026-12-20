import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { ok, type Result, type SourceAuthDetectionView, type SourceAuthKind } from "@toolway/shared";
import { CLIENT_INFO, MCP_VERSION_NEGOTIATION } from "@/modules/connectors/constants/connector.constants";
import { AUTH_DETECTION_TIMEOUT_MS } from "@/modules/sources/constants/network.constants";
import { guardedFetch } from "@/modules/sources/utils/guarded-fetch";

/** Identifies Bearer challenges that advertise MCP protected-resource metadata. */
const challengesOAuth = (challenge: string | null) =>
  Boolean(challenge && /^\s*bearer\b/i.test(challenge) && /resource_metadata\s*=\s*"?[^",\s]+/i.test(challenge));

/** Lists the path-specific and origin-wide locations for protected-resource metadata. */
const metadataUrlsOf = (url: URL) => {
  const path = url.pathname.replace(/\/+$/, "");
  const root = `${url.origin}/.well-known/oauth-protected-resource`;
  return path ? [`${root}${path}`, root] : [root];
};

/** Checks whether a metadata endpoint advertises an authorization server. */
const isProtectedResourceMetadata = async (url: string, signal: AbortSignal) => {
  const response = await guardedFetch(url, { headers: { accept: "application/json" }, signal }).catch(() => null);
  if (!response?.ok) return false;
  const body = (await response.json().catch(() => null)) as { authorization_servers?: unknown } | null;
  return Array.isArray(body?.authorization_servers) && body.authorization_servers.length > 0;
};

/** Classifies auth from the negotiation response without starting OAuth. */
const classify = async (url: URL, signal: AbortSignal): Promise<SourceAuthKind> => {
  const client = new Client(CLIENT_INFO, { versionNegotiation: MCP_VERSION_NEGOTIATION });
  let challenge: string | null | undefined;
  const transport = new StreamableHTTPClientTransport(url, {
    fetch: async (input, init) => {
      const response = await guardedFetch(input instanceof Request ? input.url : input, { ...init, signal });
      if (init?.method === "POST" && (response.status === 401 || response.status === 403)) {
        challenge = response.headers.get("www-authenticate");
      }
      return response;
    },
  });
  try {
    await client.connect(transport, { signal, timeout: AUTH_DETECTION_TIMEOUT_MS });
    return "none";
  } catch {
    if (challenge === undefined) return "unknown";
  } finally {
    await client.close();
  }
  if (challengesOAuth(challenge)) return "oauth";
  const found = await Promise.all(
    metadataUrlsOf(url).map((candidate) => isProtectedResourceMetadata(candidate, signal)),
  );
  return found.some(Boolean) ? "oauth" : "header";
};

/** Probes the source using a deadline shared with protected-resource discovery. */
export const detectSourceAuth = async (url: string): Promise<Result<SourceAuthDetectionView>> => {
  const auth = await classify(new URL(url), AbortSignal.timeout(AUTH_DETECTION_TIMEOUT_MS));
  return ok({ auth });
};
