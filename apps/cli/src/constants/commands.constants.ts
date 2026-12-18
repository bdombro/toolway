import type { Result } from "@toolway/shared";
import { activityCommand } from "@/commands/activity.command";
import { callCommand } from "@/commands/call.command";
import { catalogCommand } from "@/commands/catalog.command";
import { connectCommand } from "@/commands/connect.command";
import { contextCommand } from "@/commands/context.command";
import { doctorCommand } from "@/commands/doctor.command";
import { keysCommand } from "@/commands/keys.command";
import { loginCommand } from "@/commands/login.command";
import { logoutCommand } from "@/commands/logout.command";
import { memoriesCommand } from "@/commands/memories.command";
import { migrateCommand } from "@/commands/migrate.command";
import { openCommand } from "@/commands/open.command";
import { orgsCommand } from "@/commands/orgs.command";
import { pullCommand } from "@/commands/pull.command";
import { pushCommand } from "@/commands/push.command";
import { setupCommand } from "@/commands/setup.command";
import { serviceCommand } from "@/commands/service.command";
import { skillsCommand } from "@/commands/skills.command";
import { sourcesCommand } from "@/commands/sources.command";
import { sponsorCommand } from "@/commands/sponsor.command";
import { statusCommand } from "@/commands/status.command";
import { syncCommand } from "@/commands/sync.command";
import { toolsCommand } from "@/commands/tools.command";
import type { GuideName } from "@/constants/cli.constants";

export type CommandRunner = (args: string[]) => Promise<Result<null>>;

export const PRIMARY_COMMANDS: Record<Exclude<GuideName, "help">, CommandRunner> = {
  setup: setupCommand,
  migrate: migrateCommand,
  login: loginCommand,
  status: statusCommand,
  open: openCommand,
  push: pushCommand,
  pull: pullCommand,
  sync: syncCommand,
  call: callCommand,
  connect: connectCommand,
  doctor: doctorCommand,
  logout: logoutCommand,
  sponsor: sponsorCommand,
  service: serviceCommand,
  tools: toolsCommand,
  sources: sourcesCommand,
  activity: activityCommand,
  memories: memoriesCommand,
  skills: skillsCommand,
  catalog: catalogCommand,
  context: contextCommand,
  keys: keysCommand,
  orgs: orgsCommand,
};

export const COMMANDS: Record<string, CommandRunner> = PRIMARY_COMMANDS;
