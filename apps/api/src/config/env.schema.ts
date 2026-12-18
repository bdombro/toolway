import { homedir } from "node:os";
import { resolveDataDir } from "@toolway/shared";
import { z } from "zod";

const flag = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((value) => value === "true" || value === "1");

const flagOn = z
  .enum(["true", "false", "1", "0"])
  .default("true")
  .transform((value) => value === "true" || value === "1");

const rawServerEnvSchema = z.object({
  /** Public origin for auth and generated links; set only when it isn't http://HOST:PORT (proxy, tunnel). */
  TOOLWAY_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .url()
      .transform((url) => url.replace(/\/$/, ""))
      .optional(),
  ),
  /** Secret used for authentication, signing, and encryption. */
  TOOLWAY_SECRET: z.string().min(32, "TOOLWAY_SECRET must be at least 32 characters"),
  /** Directory containing the SQLite database and Toolway state. */
  TOOLWAY_DATA: z
    .string()
    .optional()
    .transform((value) => resolveDataDir(value, homedir())),
  /** Reject startup when the database is missing. */
  TOOLWAY_REQUIRE_EXISTING_DB: flag,
  /** Allow sign-ups after the initial account is created. */
  TOOLWAY_ALLOW_SIGNUP: flag,
  /** Permit connections to private network addresses. */
  TOOLWAY_ALLOW_PRIVATE_URLS: flagOn,
  /** Token for initial account creation; generated if omitted. */
  TOOLWAY_SETUP_TOKEN: z.string().min(16).optional(),
  /** Requests allowed per API key per minute. */
  TOOLWAY_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(240),
  /** Default OAuth client ID for Google connections. */
  TOOLWAY_GOOGLE_CLIENT_ID: z.string().optional(),
  /** Default OAuth client ID for GitHub connections. */
  TOOLWAY_GITHUB_CLIENT_ID: z.string().optional(),
  /** OAuth client ID for signing in to Toolway with GitHub. */
  TOOLWAY_GITHUB_LOGIN_CLIENT_ID: z.string().optional(),
  /** OAuth client secret for signing in to Toolway with GitHub. */
  TOOLWAY_GITHUB_LOGIN_CLIENT_SECRET: z.string().optional(),
  /** Directory containing the built dashboard assets. */
  TOOLWAY_WEB_DIST: z.string().default("../web/dist"),
  /** Address for the HTTP listener. */
  HOST: z.string().default("127.0.0.1"),
  /** Port for the HTTP listener. */
  PORT: z.coerce.number().int().default(4312),
  /** Set to development by the dev script so the Vite origin is trusted. */
  NODE_ENV: z.string().optional(),
});

// Browsers can't visit wildcard binds, and localhost keeps one cookie origin for loopback.
const LOCAL_HOSTS = new Set(["127.0.0.1", "0.0.0.0", "::", "::1", "localhost"]);

export const serverEnvSchema = rawServerEnvSchema.transform((env) => {
  const host = LOCAL_HOSTS.has(env.HOST) ? "localhost" : env.HOST.includes(":") ? `[${env.HOST}]` : env.HOST;
  return { ...env, TOOLWAY_URL: env.TOOLWAY_URL ?? `http://${host}:${env.PORT}` };
});
