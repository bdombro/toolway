import { attemptSync, ok, type Result } from "@toolway/shared";
import { db } from "@/db/connection";

/** Default lifetime of an OAuth attempt in milliseconds. */
export const OAUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;

/** Persisted state for one authorization request. */
export type OAuthAttempt = {
  /** Opaque random ID sent to the provider as OAuth state. */
  id: string;
  /** Organization that owns the source. */
  organizationId: string;
  /** Source that initiated authorization. */
  sourceName: string;
  /** PKCE verifier and any MCP discovery state, encrypted with the server secret. */
  sealedVerifier: string;
  /** Exact redirect URI sent to the provider. */
  redirectUri: string;
  /** Creation timestamp in UTC ISO 8601 format. */
  createdAt: string;
};

const COLUMNS = `id, organization_id AS organizationId, source_name AS sourceName,
  sealed_verifier AS sealedVerifier, redirect_uri AS redirectUri, created_at AS createdAt`;

/** Stores an attempt without replacing an existing ID. */
export const createOAuthAttempt = (input: OAuthAttempt): Result<null> => {
  const saved = attemptSync(
    () =>
      db
        .query(
          `INSERT INTO oauth_attempts (id, organization_id, source_name, sealed_verifier, redirect_uri, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.organizationId,
          input.sourceName,
          input.sealedVerifier,
          input.redirectUri,
          new Date(input.createdAt).toISOString(),
        ),
    "STORAGE_FAILED",
  );
  return saved.error ? saved : ok(null);
};

/** Returns the unexpired attempt, with its verifier still sealed, or null. */
export const findOAuthAttempt = (
  id: string,
  now: number = Date.now(),
  ttlMs: number = OAUTH_ATTEMPT_TTL_MS,
): Result<OAuthAttempt | null> =>
  attemptSync(
    () =>
      db
        .query<OAuthAttempt, [string, string]>(`SELECT ${COLUMNS} FROM oauth_attempts WHERE id = ? AND created_at > ?`)
        .get(id, new Date(now - ttlMs).toISOString()),
    "STORAGE_FAILED",
  );

/** Atomically deletes and returns an unexpired attempt, or returns null if unavailable. */
export const consumeOAuthAttempt = (
  id: string,
  now: number = Date.now(),
  ttlMs: number = OAUTH_ATTEMPT_TTL_MS,
): Result<OAuthAttempt | null> =>
  attemptSync(
    () =>
      db
        .query<OAuthAttempt, [string, string]>(
          `DELETE FROM oauth_attempts WHERE id = ? AND created_at > ? RETURNING ${COLUMNS}`,
        )
        .get(id, new Date(now - ttlMs).toISOString()),
    "STORAGE_FAILED",
  );

/** Deletes expired attempts and returns the number removed. */
export const expireOAuthAttempts = (now: number, ttlMs: number = OAUTH_ATTEMPT_TTL_MS): Result<number> =>
  attemptSync(
    () => db.query("DELETE FROM oauth_attempts WHERE created_at <= ?").run(new Date(now - ttlMs).toISOString()).changes,
    "STORAGE_FAILED",
  );
