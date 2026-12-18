import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { matchFeatureFixture } from "./screenshot-fixtures";

const APP_ENV_KEYS = [
  "TOOLWAY_URL",
  "TOOLWAY_SECRET",
  "TOOLWAY_DATA",
  "TOOLWAY_REQUIRE_EXISTING_DB",
  "TOOLWAY_ALLOW_SIGNUP",
  "TOOLWAY_ALLOW_PRIVATE_URLS",
  "TOOLWAY_SETUP_TOKEN",
  "TOOLWAY_RATE_LIMIT_PER_MINUTE",
  "TOOLWAY_GOOGLE_CLIENT_ID",
  "TOOLWAY_GITHUB_CLIENT_ID",
  "TOOLWAY_GITHUB_LOGIN_CLIENT_ID",
  "TOOLWAY_GITHUB_LOGIN_CLIENT_SECRET",
  "TOOLWAY_WEB_DIST",
  "HOST",
  "PORT",
] as const;

const OVERVIEW_VIEWPORT = { width: 2400, height: 1500 } as const;
const FEATURE_VIEWPORT = { width: 1600, height: 1000 } as const;
const THEMES = ["light", "dark"] as const;
const SYNTHETIC_OWNER = {
  email: "owner@toolway.local",
  password: randomBytes(24).toString("base64url"),
  name: "Demo",
};

interface FeatureCapture {
  /** Output filename stem. */
  id: "catalog" | "memory" | "skills" | "keys" | "usage" | "setup";
  /** Dashboard route that displays this feature. */
  path: string;
  /** Waits for the feature's fixture content to render. */
  waitFor: (page: Page) => Promise<void>;
}

interface ScreenshotOutput {
  /** Converted WebP in the disposable capture directory. */
  staged: string;
  /** Documentation image replaced after all captures succeed. */
  target: string;
}

const FEATURE_CAPTURES: FeatureCapture[] = [
  {
    id: "catalog",
    path: "/connectors?tab=catalog",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "Catalog" }).waitFor({ timeout: 15_000 });
      await page.getByText("Linear").first().waitFor({ timeout: 15_000 });
      await page.getByText("Cloudflare Docs").first().waitFor({ timeout: 15_000 });
    },
  },
  {
    id: "memory",
    path: "/memory",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "Memory", exact: true }).waitFor({ timeout: 15_000 });
      await page.getByText("Architecture decisions").first().waitFor({ timeout: 15_000 });
      await page.getByText("Release checklist").first().waitFor({ timeout: 15_000 });
    },
  },
  {
    id: "skills",
    path: "/skills/code-review",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "Code Review" }).waitFor({ timeout: 15_000 });
      await page.getByText("references/checklist.md").waitFor({ timeout: 15_000 });
    },
  },
  {
    id: "keys",
    path: "/api-keys",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "API keys" }).waitFor({ timeout: 15_000 });
      await page.getByText("Claude Code").first().waitFor({ timeout: 15_000 });
      await page.getByText("tw_7a9c…").waitFor({ timeout: 15_000 });
    },
  },
  {
    id: "usage",
    path: "/activity",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "Activity" }).waitFor({ timeout: 15_000 });
      await page.getByText("Live", { exact: true }).waitFor({ timeout: 15_000 });
      await page.getByText("list_issues").first().waitFor({ timeout: 15_000 });
    },
  },
  {
    id: "setup",
    path: "/setup",
    waitFor: async (page) => {
      await page.getByRole("heading", { name: "Set up agents" }).waitFor({ timeout: 15_000 });
      const step = page.getByRole("button", { name: /Hook up your agents/i });
      if ((await step.getAttribute("aria-expanded", { timeout: 15_000 })) !== "true") {
        await step.click({ timeout: 5_000 });
      }
      await page.getByRole("button", { name: "Claude Code", exact: true }).waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "Cursor", exact: true }).waitFor({ timeout: 15_000 });
    },
  },
];

const repoRoot = resolve(import.meta.dir, "../../../..");
const webDistDir = resolve(repoRoot, "apps/web/dist");
const assetsDir = resolve(repoRoot, "docs/images");
const featuresDir = join(assetsDir, "features");

if (!existsSync(join(webDistDir, "index.html"))) {
  throw new Error(`Built web assets not found at ${webDistDir}. Run "just build" first.`);
}

const tempDir = mkdtempSync(join(tmpdir(), "toolway-screenshots-"));
const scratchDbDir = join(tempDir, "db");
const setupToken = randomBytes(18).toString("base64url");

for (const key of APP_ENV_KEYS) {
  delete process.env[key];
}

process.env.HOST = "127.0.0.1";
process.env.PORT = "0";
process.env.TOOLWAY_DATA = scratchDbDir;
process.env.TOOLWAY_SECRET = randomBytes(32).toString("hex");
process.env.TOOLWAY_SETUP_TOKEN = setupToken;
process.env.TOOLWAY_REQUIRE_EXISTING_DB = "false";
process.env.TOOLWAY_ALLOW_SIGNUP = "false";
process.env.TOOLWAY_WEB_DIST = webDistDir;

const convertToWebp = async (pngPath: string, webpPath: string) => {
  const proc = Bun.spawn(["cwebp", "-quiet", "-q", "90", pngPath, "-o", webpPath], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`cwebp failed (${exitCode}): ${stderr.trim()}`);
  }
  if (!existsSync(webpPath) || statSync(webpPath).size === 0) {
    throw new Error(`Staged WebP output missing or empty: ${webpPath}`);
  }
};

const signInDemoUser = async (context: BrowserContext, baseUrl: string) => {
  const signIn = await context.request.post(`${baseUrl}/v1/auth/sign-in/email`, {
    headers: { origin: baseUrl },
    data: { email: SYNTHETIC_OWNER.email, password: SYNTHETIC_OWNER.password },
  });
  if (!signIn.ok()) throw new Error(`Screenshot demo sign-in failed (${signIn.status()}).`);
};

const waitForFontsAndPaint = async (page: Page) => {
  await page.evaluate("document.fonts.ready.then(() => undefined)");
  await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
};

const routeDemoRequests = (context: BrowserContext, baseUrl: string) =>
  context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== baseUrl || url.pathname === "/v1/system/version") return route.abort();
    const fixture = request.method() === "GET" ? matchFeatureFixture(url) : undefined;
    if (fixture === undefined) return route.continue();
    return route.fulfill({ json: { data: fixture, error: null } });
  });

let server: ReturnType<typeof Bun.serve> | undefined;
let browser: Browser | undefined;
let closeDb: (() => void) | undefined;

try {
  let handleRequest: ((request: Request) => Response | Promise<Response>) | undefined;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => handleRequest?.(request) ?? new Response("Starting screenshot demo", { status: 503 }),
  });
  const baseUrl = server.url.origin;
  process.env.TOOLWAY_URL = baseUrl;
  const [{ app }, { db }, { auth }, { migrateAuth }, { SETUP_TOKEN_HEADER }] = await Promise.all([
    import("@/app"),
    import("@/db/connection"),
    import("@/modules/auth/lib/better-auth"),
    import("@/modules/auth/lib/migrate-auth"),
    import("@/modules/auth/lib/setup-token"),
  ]);
  closeDb = () => db.close(false);

  await migrateAuth();
  handleRequest = app.fetch;

  const setupHeaders = new Headers({ [SETUP_TOKEN_HEADER]: setupToken });
  await auth.api.signUpEmail({ body: SYNTHETIC_OWNER, headers: setupHeaders });
  browser = await chromium.launch({ headless: true });

  const stagedOutputs: ScreenshotOutput[] = [];

  for (const theme of THEMES) {
    const context = await browser.newContext({
      viewport: OVERVIEW_VIEWPORT,
      colorScheme: theme,
      reducedMotion: "reduce",
      locale: "en-US",
    });

    try {
      await context.addInitScript(
        `localStorage.setItem("toolway-theme", ${JSON.stringify(theme)}); localStorage.setItem("toolway-locale", "en");`,
      );
      await routeDemoRequests(context, baseUrl);
      await signInDemoUser(context, baseUrl);

      const page = await context.newPage();
      await page.goto(`${baseUrl}/overview`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(`${baseUrl}/overview`);
      await page.getByRole("heading", { name: /welcome.*demo/i }).waitFor({ timeout: 15_000 });
      await page.getByText("Calls", { exact: true }).waitFor({ timeout: 15_000 });
      await page.locator(theme === "dark" ? "html.dark" : "html:not(.dark)").waitFor();
      await waitForFontsAndPaint(page);

      const pngPath = join(tempDir, `${theme}-overview.png`);
      const stagedWebpPath = join(tempDir, `${theme}-overview.webp`);
      await page.screenshot({ path: pngPath, type: "png", animations: "disabled" });
      await convertToWebp(pngPath, stagedWebpPath);

      stagedOutputs.push({
        staged: stagedWebpPath,
        target: join(assetsDir, `${theme}-overview.webp`),
      });
    } finally {
      await context.close();
    }
  }

  const featureContext = await browser.newContext({
    viewport: FEATURE_VIEWPORT,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-US",
  });

  try {
    await featureContext.addInitScript(
      `localStorage.setItem("toolway-theme", "dark"); localStorage.setItem("toolway-locale", "en");`,
    );
    await routeDemoRequests(featureContext, baseUrl);
    await signInDemoUser(featureContext, baseUrl);

    for (const feature of FEATURE_CAPTURES) {
      const page = await featureContext.newPage();
      try {
        await page.goto(`${baseUrl}${feature.path}`, { waitUntil: "domcontentloaded" });
        await page.waitForURL(`${baseUrl}${feature.path}`);
        await page.locator("html.dark").waitFor();
        await feature.waitFor(page);
        await waitForFontsAndPaint(page);

        const pngPath = join(tempDir, `feature-${feature.id}.png`);
        const stagedWebpPath = join(tempDir, `feature-${feature.id}.webp`);
        await page.screenshot({ path: pngPath, type: "png", animations: "disabled" });
        await convertToWebp(pngPath, stagedWebpPath);

        stagedOutputs.push({
          staged: stagedWebpPath,
          target: join(featuresDir, `${feature.id}.webp`),
        });
      } finally {
        await page.close();
      }
    }
  } finally {
    await featureContext.close();
  }

  mkdirSync(assetsDir, { recursive: true });
  mkdirSync(featuresDir, { recursive: true });
  for (const { staged, target } of stagedOutputs) {
    const tempTarget = `${target}.tmp-${process.pid}`;
    copyFileSync(staged, tempTarget);
    renameSync(tempTarget, target);
  }

  console.log(`Updated ${stagedOutputs.map((item) => item.target).join(", ")}`);
} finally {
  await browser?.close().catch(() => undefined);
  server?.stop(true);
  closeDb?.();
  rmSync(tempDir, { recursive: true, force: true });
}
