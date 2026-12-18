/*
Lightweight release script (`just release <major|minor|patch>`).
Bumps workspace versions, promotes `CHANGELOG.md`, commits all changes, tags, and pushes.
*/

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Allowed semver bump kinds. */
type Bump = "major" | "minor" | "patch";

/** Package manifests whose `"version"` field is bumped together. */
const VERSIONED_FILES = [
  "package.json",
  "apps/api/package.json",
  "apps/cli/package.json",
  "apps/web/package.json",
  "packages/shared/package.json",
];

/** Runs a command with inherited stdio; throws when it exits non-zero. */
function run(cmd: string, args: string[]): void {
  execFileSync(cmd, args, { stdio: "inherit" });
}

/** Applies a semver bump to `current`. */
function applyBump(current: string, bump: Bump): string {
  const [major, minor, patch] = current.split(".").map(Number) as [number, number, number];
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const argv = process.argv.slice(2);
const bump = argv.find((a): a is Bump => a === "major" || a === "minor" || a === "patch");
if (!bump || argv.length !== 1) {
  process.stderr.write("Usage: just release <major|minor|patch>\n");
  process.exit(1);
}

const current = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
const next = applyBump(current, bump);

const changelog = readFileSync("CHANGELOG.md", "utf8");
if (!/^## \[Unreleased\]/m.test(changelog)) {
  process.stderr.write("CHANGELOG.md is missing an `## [Unreleased]` heading.\n");
  process.exit(1);
}

for (const path of VERSIONED_FILES) {
  if (!existsSync(path)) continue;
  writeFileSync(path, readFileSync(path, "utf8").replace(/"version":\s*"[^"]+"/, `"version": "${next}"`));
}

const date = new Date().toISOString().slice(0, 10);
writeFileSync(
  "CHANGELOG.md",
  changelog.replace(/^## \[Unreleased\]/m, `## [Unreleased]\n\n## [${next}] - ${date}`),
);

run("git", ["add", "-A"]);
run("git", ["commit", "-m", `chore: release v${next}`]);
run("git", ["tag", `v${next}`]);
run("git", ["push"]);
run("git", ["push", "origin", `v${next}`]);
console.log(`Released v${next}`);
