import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.TOOLWAY_SECRET = "test-secret-0123456789abcdef0123456789abcdef";
process.env.TOOLWAY_DATA = mkdtempSync(join(tmpdir(), "toolway-test-"));
process.env.TOOLWAY_SETUP_TOKEN = "test-setup-token-0123";
process.env.TOOLWAY_URL = "http://localhost:4312";
process.env.TOOLWAY_ALLOW_SIGNUP = "true";
process.env.TOOLWAY_GITHUB_LOGIN_CLIENT_ID = "test-github-client";
process.env.TOOLWAY_GITHUB_LOGIN_CLIENT_SECRET = "test-github-secret";
process.env.TOOLWAY_WEB_DIST = join(import.meta.dir, "fixtures/web");
delete process.env.TOOLWAY_ALLOW_PRIVATE_URLS;
delete process.env.TOOLWAY_REQUIRE_EXISTING_DB;

const { migrateAuth } = await import("../src/modules/auth/lib/migrate-auth");
await migrateAuth();
