import { isDeepStrictEqual } from "node:util";
import {
  attemptSync,
  type CreateSourceInput,
  effectiveCallbackPath,
  fail,
  type ImportedOAuthInput,
  type ImportSourceInput,
  type ImportSourcesInput,
  type ImportView,
  type OAuthClientInput,
  ok,
  type Result,
  type SourceConfig,
  type SourceView,
  sourceConfigSchema,
  type UpdateSourceInput,
} from "@toolway/shared";
import { parseClientConfig } from "@toolway/shared/importers";
import { db } from "@/db/connection";
import { connectSource, disconnectSource } from "@/modules/connectors/services/connection.service";
import {
  deleteSource,
  findSource,
  findSourceView,
  insertSource,
  renameSource,
  updateEnabled,
  updateStatus,
  upsertSource,
} from "@/modules/sources/repositories/source.repository";
import { checkSourcePolicy } from "@/modules/sources/services/source-policy.service";
import type { OAuthState, Source, SourceKey } from "@/modules/sources/types/source.types";
import { HIDDEN } from "@/modules/sources/utils/redact-config";
import { seal } from "@/shared/crypto";

export { findSourceView, listSourceViews, summarizeSources } from "@/modules/sources/repositories/source.repository";

const OWN_CLIENT_KINDS = new Set(["mcp", "google"]);

const GOOGLE_SECRET_REQUIRED = "O Google exige o client secret do seu cliente OAuth.";
const SIGN_IN_AGAIN = "Sign in again to connect this source directly.";

/** Roll back storage writes even when a repository reports failure as a result. */
const sourceTransaction = <T>(run: () => Result<T>): Result<T> => {
  let failure: Result<T> | undefined;
  const saved = attemptSync(
    db.transaction(() => {
      const result = run();
      if (result.error) {
        failure = result;
        throw new Error(result.error.message);
      }
      return result;
    }),
    "STORAGE_FAILED",
  );
  return failure ?? (saved.error ? saved : saved.data);
};

/** Attempts belong to a source name and cannot survive its OAuth identity changing. */
const deleteSourceAttempts = (key: SourceKey) =>
  db.query("DELETE FROM oauth_attempts WHERE organization_id = ? AND source_name = ?").run(key.organizationId, key.name)
    .changes;

const sameOAuthProvider = (previous: SourceConfig, next: SourceConfig) =>
  (previous.kind === "google" && next.kind === "google") ||
  (previous.kind === "mcp" && next.kind === "mcp" && previous.url === next.url);

const oauthConfigChanged = (previous: SourceConfig, next: SourceConfig): boolean => {
  if (previous.kind === "mcp" && next.kind === "mcp") {
    return (
      previous.url !== next.url ||
      effectiveCallbackPath(previous.callbackPath) !== effectiveCallbackPath(next.callbackPath) ||
      !isDeepStrictEqual(previous.headers, next.headers)
    );
  }
  if (previous.kind === "google" && next.kind === "google") {
    return effectiveCallbackPath(previous.callbackPath) !== effectiveCallbackPath(next.callbackPath);
  }
  return previous.kind !== next.kind && (OWN_CLIENT_KINDS.has(previous.kind) || OWN_CLIENT_KINDS.has(next.kind));
};

/** Replace stale OAuth state atomically with the config and attempt changes; retain only usable credentials. */
const saveSourceConfig = (
  key: SourceKey,
  current: Source | undefined,
  config: SourceConfig,
  clientSetting?: OAuthClientInput | null,
  importedOAuth?: ImportedOAuthInput,
): Result<boolean> => {
  const storedClient = current?.oauth.customClient;
  const reusableClient = current && sameOAuthProvider(current.config, config) ? storedClient : undefined;
  const customClient =
    clientSetting !== undefined && OWN_CLIENT_KINDS.has(config.kind)
      ? keepStoredSecret(clientSetting, reusableClient)
      : reusableClient;
  if (config.kind === "google" && customClient && !customClient.clientSecret) {
    return fail("INVALID_INPUT", GOOGLE_SECRET_REQUIRED);
  }
  const saved = upsertSource(key.organizationId, { name: key.name, config });
  if (saved.error) return saved;
  if (
    !importedOAuth &&
    isDeepStrictEqual(storedClient, customClient) &&
    !(current && oauthConfigChanged(current.config, config))
  ) {
    return ok(false);
  }

  const deletedAttempts = deleteSourceAttempts(key);
  const oauth: OAuthState = importedOAuth ? oauthStateFromImport(importedOAuth) : {};
  if (customClient) oauth.customClient = customClient;
  db.query("UPDATE sources SET oauth = ? WHERE organization_id = ? AND name = ?").run(
    seal(oauth),
    key.organizationId,
    key.name,
  );

  const callbackChanged =
    current?.config.kind === "mcp" &&
    config.kind === "mcp" &&
    effectiveCallbackPath(current.config.callbackPath) !== effectiveCallbackPath(config.callbackPath);
  const hadOAuth =
    deletedAttempts > 0 ||
    current?.status === "needs_auth" ||
    Boolean(current?.oauth.client || current?.oauth.tokens || storedClient) ||
    callbackChanged;
  const needsAuth =
    !importedOAuth &&
    (config.kind === "google" ||
      (config.kind === "mcp" &&
        (Boolean(customClient) ||
          (hadOAuth && !Object.keys(config.headers).some((name) => name.toLowerCase() === "authorization")))));
  if (needsAuth) {
    const stored = updateStatus(key, { status: "needs_auth", error: SIGN_IN_AGAIN, toolCount: 0 });
    if (stored.error) return stored;
  }
  return ok(needsAuth);
};

export const createSource = async (
  organizationId: string,
  input: CreateSourceInput,
  {
    createOnly,
  }: {
    /** Refuse to overwrite an existing source. */
    createOnly?: boolean;
  } = {},
): Promise<Result<SourceView>> => {
  const allowed = await checkSourcePolicy(input.config);
  if (allowed.error) return allowed;
  const key = { organizationId, name: input.name };
  const saved = sourceTransaction(() => {
    if (createOnly) {
      const inserted = insertSource(organizationId, input);
      if (inserted.error) return inserted;
      if (!input.oauthClient) return ok(false);
      return saveSourceConfig(key, undefined, input.config, input.oauthClient);
    }
    const current = findSource(key);
    if (current.error && current.error.code !== "SOURCE_NOT_FOUND") return current;
    return saveSourceConfig(key, current.data ?? undefined, input.config, input.oauthClient);
  });
  if (saved.error) return saved;
  if (saved.data) await disconnectSource(key);
  else await connectSource(key);
  return findSourceView(key);
};

export const addSourceAccount = async (key: SourceKey, name: string): Promise<Result<SourceView>> => {
  const view = findSourceView(key);
  if (view.error) return view;
  const { config, auth, oauthClientId, status } = view.data;
  if (config.kind === "google") return createSource(key.organizationId, { name, config }, { createOnly: true });
  if (
    config.kind !== "mcp" ||
    Object.keys(config.headers).length !== 0 ||
    (auth !== "oauth" && !oauthClientId && status !== "needs_auth")
  )
    return fail("OAUTH_UNSUPPORTED");

  const source = findSource(key);
  if (source.error) return source;
  return createSource(key.organizationId, { name, config, oauthClient: source.data.oauth.customClient }, {
    createOnly: true,
  });
};

const keepStoredSecret = (next: OAuthClientInput | null, stored: OAuthClientInput | undefined) => {
  if (!next) return undefined;
  const sameClient = stored?.clientId === next.clientId;
  return !next.clientSecret && sameClient && stored.clientSecret
    ? { ...next, clientSecret: stored.clientSecret }
    : next;
};

const SECRET_RECORDS = ["headers", "query", "env"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Merge a partial config onto the stored one; HIDDEN entries in secret records keep their stored values. */
const mergeSourceConfig = (current: SourceConfig, patch: Record<string, unknown>): Result<SourceConfig> => {
  // A kind change starts from scratch so fields of the old kind don't leak into the new one.
  const base: Record<string, unknown> = patch.kind === undefined || patch.kind === current.kind ? { ...current } : {};
  const merged: Record<string, unknown> = { ...base, ...patch };
  for (const field of SECRET_RECORDS) {
    const next = patch[field];
    if (!isRecord(next)) continue;
    const stored = isRecord(base[field]) ? base[field] : {};
    merged[field] = Object.fromEntries(
      Object.entries(next).flatMap(([name, value]) => {
        if (value !== HIDDEN) return [[name, value]];
        return name in stored ? [[name, stored[name]]] : [];
      }),
    );
  }
  const parsed = sourceConfigSchema.safeParse(merged);
  if (!parsed.success) return fail("INVALID_INPUT", parsed.error.issues[0]?.message, parsed.error.issues);
  return ok(parsed.data);
};

export const updateSource = async (
  key: SourceKey,
  input: UpdateSourceInput,
): Promise<Result<SourceView>> => {
  let config: SourceConfig | undefined;
  if (input.config) {
    const current = findSource(key);
    if (current.error) return current;
    const merged = mergeSourceConfig(current.data.config, input.config);
    if (merged.error) return merged;
    const allowed = await checkSourcePolicy(merged.data);
    if (allowed.error) return allowed;
    config = merged.data;
  }
  const target = { organizationId: key.organizationId, name: input.name ?? key.name };
  const renamed = target.name !== key.name;
  const saved = sourceTransaction(() => {
    const current = findSource(key);
    if (current.error) return current;
    if (renamed) {
      const taken = findSource(target);
      if (!taken.error) return fail("ALREADY_EXISTS", `A connection named "${target.name}" already exists.`);
      if (taken.error.code !== "SOURCE_NOT_FOUND") return taken;
      const stored = renameSource(key, target.name);
      if (stored.error) return stored;
      deleteSourceAttempts(key);
    }
    const configChanged = config !== undefined || input.oauthClient !== undefined;
    const auth = configChanged
      ? saveSourceConfig(target, current.data, config ?? current.data.config, input.oauthClient)
      : ok(false);
    if (auth.error) return auth;
    if (input.enabled !== undefined) {
      const toggled = updateEnabled(target, input.enabled);
      if (toggled.error) return toggled;
    }
    return ok({
      enabled: input.enabled ?? current.data.enabled,
      needsAuth: auth.data,
    });
  });
  if (saved.error) return saved;
  if (renamed) await disconnectSource(key);
  if (saved.data.enabled && !saved.data.needsAuth) await connectSource(target);
  else await disconnectSource(target);
  return findSourceView(target);
};

export const testSource = async (key: SourceKey): Promise<Result<SourceView>> => {
  await connectSource(key);
  return findSourceView(key);
};

export const removeSource = async (key: SourceKey): Promise<Result<null>> => {
  const removed = sourceTransaction(() => {
    const current = findSource(key);
    if (current.error) return current;
    deleteSourceAttempts(key);
    return deleteSource(key);
  });
  if (removed.error) return removed;
  await disconnectSource(key);
  return removed;
};

const oauthStateFromImport = (oauth: ImportedOAuthInput, now = Date.now()): OAuthState => {
  const expiresIn = oauth.expiresAt ? Math.floor((oauth.expiresAt - now) / 1000) : undefined;
  return {
    client: { client_id: oauth.clientId, ...(oauth.clientSecret ? { client_secret: oauth.clientSecret } : {}) },
    tokens: {
      access_token: oauth.accessToken ?? "",
      token_type: oauth.tokenType ?? "Bearer",
      ...(oauth.refreshToken ? { refresh_token: oauth.refreshToken } : {}),
      ...(oauth.scope ? { scope: oauth.scope } : {}),
      ...(expiresIn !== undefined && expiresIn > 0 ? { expires_in: expiresIn } : {}),
    },
    imported: true,
  };
};

export const importSources = async (organizationId: string, input: ImportSourcesInput): Promise<Result<ImportView>> => {
  const parsed: Result<ImportSourceInput[]> =
    "config" in input ? parseClientConfig(input.config, {}) : ok(input.sources);
  if (parsed.error) return parsed;
  const checks = await Promise.all(parsed.data.map((source) => checkSourcePolicy(source.config)));
  const permitted = parsed.data.filter((_, index) => !checks[index]?.error);
  const alreadyConnected = new Set(
    permitted
      .filter((source) => findSourceView({ organizationId, name: source.name }).data?.status === "ok")
      .map((source) => source.name),
  );
  const allowed = permitted.filter((source) => !alreadyConnected.has(source.name));
  const skipped = parsed.data.flatMap((source, index) => {
    const reason = checks[index]?.error?.message;
    return reason ? [{ name: source.name, reason }] : [];
  });
  const saved = sourceTransaction(() => {
    const signIn = new Set<string>();
    for (const { name, config, oauth } of allowed) {
      const key = { organizationId, name };
      const current = findSource(key);
      if (current.error && current.error.code !== "SOURCE_NOT_FOUND") return current;
      const stored = saveSourceConfig(
        key,
        current.data ?? undefined,
        config,
        undefined,
        config.kind === "mcp" ? oauth : undefined,
      );
      if (stored.error) return stored;
      if (stored.data) signIn.add(name);
    }
    return ok(signIn);
  });
  if (saved.error) return saved;
  const results = await Promise.all(
    allowed.map(async ({ name }) => {
      const key = { organizationId, name };
      if (saved.data.has(name)) {
        await disconnectSource(key);
        return false;
      }
      return !(await connectSource(key)).error;
    }),
  );
  return ok({
    imported: permitted.map((source) => source.name),
    connected: [...alreadyConnected, ...allowed.filter((_, index) => results[index]).map((source) => source.name)],
    skipped,
  });
};
