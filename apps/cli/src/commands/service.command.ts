import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fail, ok, type Result } from "@toolway/shared";
import { cliEnv } from "@/config/env";
import { runNoun } from "@/lib/noun";
import { printJson, wantsJson } from "@/lib/json-output";

const SERVICE_LABEL = "io.github.bdombro.toolway.server";

/** Supported actions for the installed service. */
export type ServiceAction = "start" | "stop" | "restart" | "status";

export interface ServiceActionResult {
  /** Requested service action. */
  action: ServiceAction;
  /** Whether launchd changed the service state. */
  changed: boolean;
  /** Whether the service is running after the action. */
  running: boolean;
  /** Whether the service was loaded before the action. */
  previouslyRunning: boolean;
}

/** Result of one launchctl subprocess. */
export interface LaunchctlResult {
  /** Process exit status from launchctl. */
  exitCode: number;
  /** Trimmed standard error from launchctl. */
  stderr: string;
}

export interface ServiceControlOptions {
  /** Platform used for launchd support checks. */
  platform?: NodeJS.Platform;
  /** User ID used to build the launchd domain. */
  uid?: number;
  /** Home directory containing the LaunchAgent plist. */
  home?: string;
  /** Checks whether the LaunchAgent plist exists. */
  exists?: (path: string) => boolean;
  /** Runs launchctl with the supplied arguments. */
  run?: (args: string[]) => Promise<LaunchctlResult>;
}

const runLaunchctl = async (args: string[]): Promise<LaunchctlResult> => {
  const child = Bun.spawn(["launchctl", ...args], { stdout: "pipe", stderr: "pipe" });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  return { exitCode, stderr: stderr.trim() };
};

const failureMessage = (action: ServiceAction, result: LaunchctlResult) => {
  const detail = result.stderr ? `: ${result.stderr}` : ".";
  return `Could not ${action} the Toolway service${detail}`;
};

export const serviceStatusText = (running: boolean, url: string) =>
  running
    ? `Toolway service is running at ${url}.`
    : `Toolway service is stopped. Configured URL: ${url}.`;

export const runServiceAction = async (
  action: ServiceAction,
  options: ServiceControlOptions = {},
): Promise<Result<ServiceActionResult>> => {
  if ((options.platform ?? process.platform) !== "darwin")
    return fail("INVALID_INPUT", "Toolway service commands are only supported on macOS.");

  const uid = options.uid ?? process.getuid?.();
  if (uid === undefined)
    return fail("INVALID_INPUT", "Toolway could not identify the macOS user service domain.");

  const home = options.home ?? homedir();
  const plist = join(home, "Library", "LaunchAgents", `${SERVICE_LABEL}.plist`);
  if (!(options.exists ?? existsSync)(plist))
    return fail("INVALID_INPUT", "Toolway service is not installed. Run `just install` from the checkout.");

  const run = options.run ?? runLaunchctl;
  const target = `gui/${uid}/${SERVICE_LABEL}`;
  const loaded = (await run(["print", target])).exitCode === 0;

  if (action === "status")
    return ok({ action, changed: false, running: loaded, previouslyRunning: loaded });
  if (action === "start" && loaded)
    return ok({ action, changed: false, running: true, previouslyRunning: true });
  if (action === "stop" && !loaded)
    return ok({ action, changed: false, running: false, previouslyRunning: false });

  const args =
    action === "stop"
      ? ["bootout", target]
      : action === "restart" && loaded
        ? ["kickstart", "-k", target]
        : ["bootstrap", `gui/${uid}`, plist];
  const result = await run(args);
  if (result.exitCode !== 0) return fail("INTERNAL", failureMessage(action, result));

  return ok({
    action,
    changed: true,
    running: action !== "stop",
    previouslyRunning: loaded,
  });
};

const printSuccess = (result: ServiceActionResult, json: boolean) => {
  if (result.action === "status" && json) {
    printJson({ ...result, url: cliEnv.TOOLWAY_URL });
    return;
  }

  if (json) {
    printJson(result);
    return;
  }

  if (result.action === "status") {
    console.log(serviceStatusText(result.running, cliEnv.TOOLWAY_URL));
    return;
  }

  if (!result.changed) {
    console.log(`Toolway service is already ${result.running ? "running" : "stopped"}.`);
    return;
  }

  const verb =
    result.action === "stop"
      ? "stopped"
      : result.action === "restart" && result.previouslyRunning
        ? "restarted"
        : "started";
  console.log(`Toolway service ${verb}.`);
};

const actionVerb = (action: ServiceAction) => async (args: string[]): Promise<Result<null>> => {
  if (args.some((arg) => arg !== "--json"))
    return fail("USAGE", `Usage: toolway service ${action} [--json]`);

  const result = await runServiceAction(action);
  if (result.error) return result;
  printSuccess(result.data, wantsJson(args));
  return ok(null);
};

export const serviceCommand = (args: string[]): Promise<Result<null>> =>
  runNoun(
    "service",
    {
      start: actionVerb("start"),
      stop: actionVerb("stop"),
      restart: actionVerb("restart"),
      status: actionVerb("status"),
    },
    args,
  );
