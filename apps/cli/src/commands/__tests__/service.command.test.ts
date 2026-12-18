import { describe, expect, test } from "bun:test";
import {
  runServiceAction,
  serviceStatusText,
  type ServiceAction,
  type ServiceControlOptions,
} from "@/commands/service.command";

const home = "/Users/test";
const plist = `${home}/Library/LaunchAgents/io.github.bdombro.toolway.server.plist`;
const target = "gui/501/io.github.bdombro.toolway.server";

const setup = (loaded: boolean, exitCode = 0) => {
  const calls: string[][] = [];
  const options: ServiceControlOptions = {
    platform: "darwin",
    uid: 501,
    home,
    exists: (path) => path === plist,
    run: async (args) => {
      calls.push(args);
      if (args[0] === "print") return { exitCode: loaded ? 0 : 3, stderr: loaded ? "" : "not loaded" };
      return { exitCode, stderr: exitCode ? "launchd failed" : "" };
    },
  };
  return { calls, options };
};

describe("service command", () => {
  test("status includes the configured URL", () => {
    expect(serviceStatusText(true, "http://localhost:4312")).toBe(
      "Toolway service is running at http://localhost:4312.",
    );
    expect(serviceStatusText(false, "https://toolway.example")).toBe(
      "Toolway service is stopped. Configured URL: https://toolway.example.",
    );
  });

  const cases: [ServiceAction, boolean, boolean, string[] | null][] = [
    ["status", true, false, null],
    ["status", false, false, null],
    ["start", true, false, null],
    ["stop", false, false, null],
    ["start", false, true, ["bootstrap", "gui/501", plist]],
    ["stop", true, true, ["bootout", target]],
    ["restart", true, true, ["kickstart", "-k", target]],
    ["restart", false, true, ["bootstrap", "gui/501", plist]],
  ];

  test.each(cases)(
    "%s with loaded=%s changes=%s",
    async (action, loaded, changed, finalCommand) => {
      const { calls, options } = setup(loaded);
      const result = await runServiceAction(action, options);

      expect(result.error).toBeNull();
      expect(result.data).toMatchObject({ action, changed, previouslyRunning: loaded });
      expect(result.data?.running).toBe(action === "status" ? loaded : action !== "stop");
      expect(calls).toEqual([["print", target], ...(finalCommand ? [finalCommand] : [])]);
    },
  );

  test.each(["start", "stop", "restart", "status"] as ServiceAction[])(
    "%s requires macOS and an installed service",
    async (action) => {
    const unsupported = await runServiceAction(action, { platform: "linux" });
    expect(unsupported.error?.message).toContain("only supported on macOS");

    const missing = await runServiceAction(action, { ...setup(true).options, exists: () => false });
    expect(missing.error?.message).toContain("not installed");
    },
  );

  test("surfaces launchctl failures", async () => {
    const { options } = setup(false, 5);
    const result = await runServiceAction("start", options);

    expect(result.error).toMatchObject({
      code: "INTERNAL",
      message: "Could not start the Toolway service: launchd failed",
    });
  });
});
