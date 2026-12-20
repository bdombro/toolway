import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { env } from "@/config/env";
import { db } from "@/db/connection";
import type { McpOAuthAttemptSecrets } from "@/modules/oauth/providers/oauth-client.provider";
import { findOAuthAttempt, OAUTH_ATTEMPT_TTL_MS } from "@/modules/oauth/repositories/oauth-attempt.repository";
import { completeLogin } from "@/modules/oauth/services/oauth.service";
import { findSource, upsertSource } from "@/modules/sources/repositories/source.repository";
import { unseal } from "@/shared/crypto";
import { body, call, signUp, type TestAccount } from "../../../../../test/helpers";
import { type FakeMcpServer, GOOD_CODE, startFakeMcp, withEnv } from "../../../../../test/sources-helpers";

let account: TestAccount;
let server: FakeMcpServer;
let restore: () => void;

beforeAll(async () => {
  restore = withEnv("TOOLWAY_ALLOW_PRIVATE_URLS", true);
  account = await signUp("OAuth Attempt Owner");
  server = startFakeMcp({ requireToken: true });
});

afterAll(() => {
  restore();
  server.stop();
});

const start = async (name: string, callbackPath?: string) => {
  const created = await call("/v1/sources", {
    method: "POST",
    cookie: account.cookie,
    json: { name, config: { kind: "mcp", url: server.mcpUrl, ...(callbackPath ? { callbackPath } : {}) } },
  });
  expect(created.status).toBe(201);
  const response = await call(`/v1/sources/${name}/oauth`, { method: "POST", cookie: account.cookie });
  expect(response.status).toBe(200);
  const { data } = await body<{ authorizationUrl: string | null }>(response);
  expect(data.authorizationUrl).toBeTruthy();
  const authorization = new URL(data.authorizationUrl ?? "");
  const state = authorization.searchParams.get("state") ?? "";
  expect(state).toBeTruthy();
  expect(state).not.toBe(name);
  const saved = findOAuthAttempt(state);
  expect(saved.error).toBeNull();
  expect(saved.data).toBeTruthy();
  return { authorization, state, saved: saved.data! };
};

const callback = (path: string, query: Record<string, string>, cookie = account.cookie) =>
  call(`${path}?${new URLSearchParams(query)}`, { cookie });

const callbackError = (response: Response) => {
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location") ?? "", "http://localhost").searchParams.get("oauth_error");
};

const callbackPaths: [string, string | undefined, string][] = [
  ["default", undefined, "/v1/oauth/callback"],
  ["short", "/callback", "/callback"],
  ["custom", "/integrations/oauth/return", "/integrations/oauth/return"],
];

test.each(callbackPaths)("completes %s callback using its saved attempt", async (name, configuredPath, path) => {
  const { authorization, state, saved } = await start(name, configuredPath);
  const redirectUri = new URL(path, env.TOOLWAY_URL).href;
  expect(saved.redirectUri).toBe(redirectUri);
  expect(authorization.searchParams.get("redirect_uri")).toBe(redirectUri);
  const secrets = unseal<McpOAuthAttemptSecrets>(saved.sealedVerifier);
  expect(secrets.error).toBeNull();
  expect(secrets.data?.discovery.authorizationServerMetadata?.issuer).toBe(server.base);
  expect(authorization.searchParams.get("code_challenge")).toBe(
    createHash("sha256").update(secrets.data!.verifier).digest("base64url"),
  );

  const response = await callback(path, { state, code: GOOD_CODE, iss: server.base });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(`/connectors/${name}?oauth=done`);
  expect(server.tokenRequests.at(-1)?.form).toMatchObject({
    code: GOOD_CODE,
    code_verifier: secrets.data?.verifier,
    redirect_uri: redirectUri,
  });
  expect(findOAuthAttempt(state).data).toBeNull();
  expect(findSource({ organizationId: account.organizationId, name }).data?.oauth.tokens?.access_token).toBeTruthy();
});

test.each(["code", "error"] as const)(
  "rejects an OAuth %s callback from a different issuer before using the response",
  async (kind) => {
    const { state } = await start(`issuer_${kind}`);
    const tokenCount = server.tokenRequests.length;
    const query: Record<string, string> = kind === "code"
      ? { code: GOOD_CODE }
      : { error: "access_denied", error_description: "Untrusted error text" };
    const response = await callback("/v1/oauth/callback", { ...query, state, iss: "https://other.invalid" });
    const message = callbackError(response);
    expect(message).toMatch(/issuer/i);
    expect(message).not.toContain("Untrusted error text");
    expect(server.tokenRequests).toHaveLength(tokenCount);
    expect(findOAuthAttempt(state).data).toBeNull();
  },
);

test("wrong callback path leaves the attempt and tokens untouched", async () => {
  const { state, saved } = await start("wrong_path", "/callback");
  const tokenCount = server.tokenRequests.length;
  const response = await callback("/wrong-oauth-path", { state, code: GOOD_CODE });
  expect(response.status).toBe(409);
  expect(await response.text()).toBe("OAuth callback path does not match the saved redirect URI.");
  const fixed = await callback("/v1/oauth/callback", { state, code: GOOD_CODE });
  expect(fixed.status).toBe(409);
  expect(await fixed.text()).toBe("OAuth callback path does not match the saved redirect URI.");
  expect(server.tokenRequests).toHaveLength(tokenCount);
  expect(findOAuthAttempt(state).data).toEqual(saved);
  expect(findSource({ organizationId: account.organizationId, name: "wrong_path" }).data?.oauth.tokens).toBeUndefined();

  const completed = await callback("/callback", { state, code: GOOD_CODE });
  expect(completed.headers.get("location")).toBe("/connectors/wrong_path?oauth=done");
  expect(server.tokenRequests).toHaveLength(tokenCount + 1);
});

test("unknown and stale states fall through on dynamic paths", async () => {
  const { state } = await start("stale", "/callback");
  db.query("UPDATE oauth_attempts SET created_at = ? WHERE id = ?").run(
    new Date(Date.now() - OAUTH_ATTEMPT_TTL_MS - 1000).toISOString(),
    state,
  );
  const tokenCount = server.tokenRequests.length;
  const fallback = await call("/callback");
  const fallbackBody = await fallback.text();
  for (const candidate of [crypto.randomUUID(), state]) {
    const response = await callback("/callback", { state: candidate, code: GOOD_CODE }, "");
    expect(response.status).toBe(fallback.status);
    expect(response.headers.get("content-type")).toBe(fallback.headers.get("content-type"));
    expect(await response.text()).toBe(fallbackBody);
  }
  expect(server.tokenRequests).toHaveLength(tokenCount);

  const missing = await call("/v1/oauth/callback", { cookie: account.cookie });
  expect(missing.status).toBe(400);
  expect(await missing.text()).toBe("Missing OAuth state. Start sign-in again.");
  const unknown = await callback("/v1/oauth/callback", { state: crypto.randomUUID(), code: GOOD_CODE });
  expect(unknown.status).toBe(400);
  expect(await unknown.text()).toBe("Unknown OAuth state. Start sign-in again.");
  const expired = await callback("/v1/oauth/callback", { state, code: GOOD_CODE });
  expect(expired.status).toBe(400);
  expect(await expired.text()).toBe("OAuth state expired. Start sign-in again.");
});

test("saved redirect URI wins over configuration drift after start", async () => {
  const { state, saved } = await start("drift", "/callback");
  // Model drift without the source update route, which invalidates pending attempts.
  const changed = upsertSource(account.organizationId, {
    name: "drift",
    config: { kind: "mcp", url: server.mcpUrl, headers: {}, callbackPath: "/new-oauth-callback" },
  });
  expect(changed.error).toBeNull();
  const restoreToolwayUrl = withEnv("TOOLWAY_URL", "https://changed.example");
  try {
    const response = await callback("/callback", { state, code: GOOD_CODE });
    expect(response.headers.get("location")).toBe("/connectors/drift?oauth=done");
    expect(server.tokenRequests.at(-1)?.form.redirect_uri).toBe(saved.redirectUri);
    expect(findOAuthAttempt(state).data).toBeNull();
  } finally {
    restoreToolwayUrl();
  }
});

test("protected v1 routes take precedence over a pending dynamic callback", async () => {
  const { state, saved } = await start("protected", "/callback");
  const tokenCount = server.tokenRequests.length;
  const sources = await callback("/v1/sources", { state, code: GOOD_CODE });
  expect(sources.status).toBe(200);
  expect(Array.isArray((await body<unknown[]>(sources)).data)).toBe(true);
  const missing = await callback("/v1/no-such-route", { state, code: GOOD_CODE });
  expect(missing.status).toBe(404);
  expect(server.tokenRequests).toHaveLength(tokenCount);
  expect(findOAuthAttempt(state).data).toEqual(saved);
});

test("local validation, provider rejection, and exchange failure remain distinct", async () => {
  const local = await start("local_error", "/callback");
  const tokenCount = server.tokenRequests.length;
  const missingCode = await callback("/callback", { state: local.state });
  expect(callbackError(missingCode)).toBe("Missing OAuth authorization code.");
  expect(server.tokenRequests).toHaveLength(tokenCount);

  const rejected = await start("provider_error", "/callback");
  expect(rejected.state).not.toBe(local.state);
  const provider = await callback("/callback", {
    state: rejected.state,
    error: "access_denied",
    error_description: "Permission denied",
  });
  expect(callbackError(provider)).toBe(
    `Provider rejected OAuth authorization: Permission denied. Check the local OAuth client and its registered callback URL (${rejected.saved.redirectUri}).`,
  );
  expect(server.tokenRequests).toHaveLength(tokenCount);

  const exchange = await start("exchange_error", "/callback");
  const failed = await callback("/callback", { state: exchange.state, code: "bad-code" });
  expect(callbackError(failed)).toStartWith("OAuth token exchange failed:");
  expect(server.tokenRequests.length).toBeGreaterThan(tokenCount);
  expect(server.tokenRequests.at(-1)?.form.code).toBe("bad-code");
  expect(findOAuthAttempt(local.state).data).toBeNull();
  expect(findOAuthAttempt(rejected.state).data).toBeNull();
  expect(findOAuthAttempt(exchange.state).data).toBeNull();
});

test("rejects cross-organization callbacks, direct completeLogin mismatches, and unapproved redirect URIs", async () => {
  const other = await signUp("Other OAuth Org");
  const { state, saved } = await start("cross_org", "/callback");

  const crossOrg = await call(`/callback?state=${encodeURIComponent(state)}&code=${GOOD_CODE}`, {
    cookie: other.cookie,
  });
  expect(crossOrg.status).toBe(409);
  expect(findOAuthAttempt(state).data).toEqual(saved);

  const wrongSource = await completeLogin(
    { organizationId: account.organizationId, name: "different_source" },
    { attemptId: state, callbackPath: "/callback", code: GOOD_CODE },
  );
  expect(wrongSource.error?.code).toBe("INVALID_INPUT");

  const wrongPath = await completeLogin(
    { organizationId: account.organizationId, name: "cross_org" },
    { attemptId: state, callbackPath: "/wrong-path", code: GOOD_CODE },
  );
  expect(wrongPath.error?.code).toBe("INVALID_INPUT");

  const expiredAt = new Date(Date.now() - OAUTH_ATTEMPT_TTL_MS - 1_000).toISOString();
  db.query("UPDATE oauth_attempts SET created_at = ? WHERE id = ?").run(expiredAt, state);
  const expired = await completeLogin(
    { organizationId: account.organizationId, name: "cross_org" },
    { attemptId: state, callbackPath: "/callback", code: GOOD_CODE },
  );
  expect(expired.error?.message).toContain("expired");

  const picky = startFakeMcp({ requireToken: true, allowedRedirectUris: ["http://localhost:4312/other"] });
  try {
    await call("/v1/sources", {
      method: "POST",
      cookie: account.cookie,
      json: { name: "picky_redirect", config: { kind: "mcp", url: picky.mcpUrl } },
    });
    const started = await call("/v1/sources/picky_redirect/oauth", { method: "POST", cookie: account.cookie });
    expect((await body(started)).error?.message).toContain("rejected the OAuth callback URL");
  } finally {
    picky.stop();
  }
});
