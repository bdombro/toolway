import { join } from "node:path";
import { cliEnv } from "@/config/env";

export const DATA_DIR = cliEnv.TOOLWAY_DATA;

export const CONFIG_FILE = join(DATA_DIR, "config.json");

export const PUSH_STATE_FILE = join(DATA_DIR, "state.json");

export const HEALTH_TIMEOUT_MS = 2500;

export const SKILL_MARKER_FILE = ".toolway";

export const SKILLS_TARGET_DIR = join(cliEnv.TOOLWAY_HOME, ".claude", "skills");

export const SKILL_PAGE_SIZE = 100;

export const AGENT_KEY_NAME_MAX = 64;

export const NO_BROWSER_FLAG = "--no-browser";

export interface CommandGuide {
  /** Command syntax shown in help. */
  usage: string;
  /** Short description of the command. */
  summary: string;
  /** Optional flag and behavior details. */
  details?: string;
}

export const COMMAND_GUIDE = {
  setup: {
    usage: "setup",
    summary: "Set up everything in one go: login, connect, migrate, pull and doctor",
    details: "--no-browser prints the sign-in link instead of opening it, --verbose shows every detail",
  },
  login: { usage: "login", summary: "Sign in through the browser and save this computer's key" },
  connect: {
    usage: "connect",
    summary: "Register the toolway MCP in Claude Code, Codex, Cursor, Grok and more",
    details: "and turn off native memory where the agent has it",
  },
  migrate: {
    usage: "migrate",
    summary: "Bring everything from your agents at once, accounts already connected",
    details: "--yes skips the confirmation, --replace leaves only toolway in the agents",
  },
  push: { usage: "push", summary: "Send memories, skills and instructions from your local agents" },
  pull: {
    usage: "pull",
    summary: "Write the toolway rule to every agent's global instructions and fetch new skills",
    details: "--agents claude,codex,cursor,grok,gemini,antigravity,opencode,agents | --skills-dir <path>",
  },
  call: {
    usage: "call <source.tool> [args]",
    summary: "Call an installed MCP tool from the command line",
    details: "reads JSON or --yaml from args or stdin, --yaml also formats output as YAML",
  },
  sync: {
    usage: "sync",
    summary: "push, then pull",
    details: "accepts the same --agents and --skills-dir flags as pull",
  },
  tools: {
    usage: "tools search|list|get",
    summary: "Find tools and inspect their input schemas",
    details: "search <query> | list [--schemas] | get <source>.<tool>",
  },
  sources: {
    usage: "sources list|get|tools|add|edit|rm|test|login|account",
    summary: "Manage connections to MCP servers and APIs",
    details:
      "list | get <name> | tools <name> | add [name] (--file <path>|- | --url <url>) | edit <name> [--file <path>|-] | rm <name> | test <name> | login <name> | account <name> <new-name>",
  },
  activity: {
    usage: "activity [summary]",
    summary: "Show recent tool calls or a usage summary",
    details: "[--source <name>] [--limit <n>] | summary",
  },
  memories: {
    usage: "memories list|get|versions|add|edit|rm|import",
    summary: "Read and edit stored memories",
    details:
      "list [--query <q>] | get <slug> | versions <slug> | add <slug> (--file <path>|-) | edit <slug> (--file <path>|-) | rm <slug> | import <file>",
  },
  skills: {
    usage: "skills list|get|files|install|edit|rm",
    summary: "Manage skills, or install one from GitHub, skills.sh or a local file",
    details:
      "list | get <slug> | files <slug> | install <source> [--skill <name or path>] [--list] | edit <slug> --file <path> | rm <slug>",
  },
  catalog: {
    usage: "catalog search|install",
    summary: "Browse and install connectors from the catalog",
    details: "search [query] | install <id>",
  },
  context: {
    usage: "context search|brief",
    summary: "Search stored context or print the agent brief",
    details: "search <query> | brief",
  },
  keys: {
    usage: "keys list|add|reveal|rm|activity",
    summary: "Manage API keys",
    details: "list | add <name> | reveal <id> | rm <id> | activity <id>",
  },
  orgs: {
    usage: "orgs list|add|rename|rm|use",
    summary: "Manage organizations and switch between them",
    details: "list | add <name> | rename <id> <name> | rm <id> | use <name>",
  },
  service: {
    usage: "service start|stop|restart|status",
    summary: "Start, stop, restart or check the installed macOS service",
  },
  status: { usage: "status", summary: "Show the server, your account and what is stored in it" },
  doctor: { usage: "doctor", summary: "Check that your agents use only toolway for memory and skills" },
  open: { usage: "open", summary: "Open the toolway dashboard in the browser" },
  logout: { usage: "logout", summary: "Revoke this computer's key and clear the config" },
  sponsor: { usage: "sponsor", summary: "Support toolway on GitHub Sponsors" },
  help: { usage: "help", summary: "Show this help (or <command> --help)" },
} as const satisfies Record<string, CommandGuide>;

export type GuideName = keyof typeof COMMAND_GUIDE;

export const COMMAND_GROUPS: {
  /** Heading shown above the commands. */
  title: string;
  /** Commands listed in this group. */
  commands: GuideName[];
}[] = [
  { title: "Get started", commands: ["setup", "login", "connect", "migrate"] },
  { title: "Daily", commands: ["push", "pull", "sync", "call", "status", "doctor"] },
  {
    title: "Manage",
    commands: ["tools", "sources", "activity", "memories", "skills", "catalog", "context", "keys", "orgs"],
  },
  { title: "Other", commands: ["service", "open", "logout", "sponsor", "help"] },
];

export const GLOBAL_FLAGS: [string, string][] = [
  ["--json", "print only the result as JSON on stdout"],
  ["--no-motion", "turn off animations (also NO_COLOR, CI or TOOLWAY_NO_MOTION=1)"],
  ["--verbose", "show error details"],
  ["-v, --version", "print the CLI version"],
  ["-h, --help", "show this help"],
];

export const HELP_INTRO = "Your memories, skills and connections, the same in every agent.";

export const HELP_USAGE = "toolway [command] [flags]   run it alone to open the menu";

export const HELP_FOOTER = "TOOLWAY_URL picks the server (default http://localhost:4312); TOOLWAY_API_KEY overrides the saved key.";

export const SPONSOR_URL = "https://github.com/sponsors/bdombro";

export const SPONSOR_PROMPT = "Enjoying toolway? Sponsor:";

export const BANNER_COMMANDS = ["setup", "connect", "migrate", "doctor"];

export const HELP_NAMES = ["help", "--help", "-h"];

export const VERSION_NAMES = ["version", "--version", "-v"];
