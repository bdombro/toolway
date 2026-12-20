import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import {
  contextSearchSchema,
  MEMORY_IMPORT_TOOL_LIMIT,
  memorySlugSchema,
  memoryWriteSchema,
  ok,
  skillFileSchema,
  skillSlugSchema,
  skillWriteSchema,
} from "@toolway/shared";
import { z } from "zod";
import { RESERVED_SOURCES } from "@/modules/activity/constants/activity.constants";
import { recordToolCall } from "@/modules/activity/repositories/activity.repository";
import { findTool, getServerInstructions } from "@/modules/connectors/services/connection.service";
import { pinnedInstructions, searchContext } from "@/modules/context/services/context.service";
import {
  GATEWAY_INFO,
  GATEWAY_INSTRUCTIONS,
  GATEWAY_PINNED_MAX_CHARS,
  TOOL_DESCRIPTIONS,
} from "@/modules/gateway/constants/gateway.constants";
import { toToolResponse } from "@/modules/gateway/mcp/tool-response";
import { runCode } from "@/modules/gateway/services/execute.service";
import { searchTools } from "@/modules/gateway/services/search.service";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { findMemory, importMemoryItems, writeMemory } from "@/modules/memories/services/memory.service";
import { findSkill, findSkillFile, writeSkill, writeSkillFile } from "@/modules/skills/services/skill.service";
import { listSourceViews } from "@/modules/sources/services/source.service";
import { redactView } from "@/modules/sources/utils/redact-config";

/** Register Toolway's gateway tools and instructions for the authenticated caller. */
export const createGatewayServer = (caller: GatewayCaller) => {
  const { organizationId } = caller;
  const pinned = pinnedInstructions(organizationId, GATEWAY_PINNED_MAX_CHARS);
  const instructions = [GATEWAY_INSTRUCTIONS, pinned.data ?? ""].filter(Boolean).join("\n\n");
  const server = new McpServer(GATEWAY_INFO, { instructions });
  /** Record a gateway tool's outcome against the caller's organization and key. */
  const track = async (source: string, tool: string, run: () => CallToolResult | Promise<CallToolResult>) => {
    const startedAt = performance.now();
    const response = await run();
    recordToolCall({
      organizationId,
      apiKeyId: caller.apiKeyId,
      source,
      tool,
      ok: !response.isError,
      durationMs: performance.now() - startedAt,
    });
    return response;
  };

  server.registerTool("list_connections", { description: TOOL_DESCRIPTIONS.listConnections, inputSchema: {} }, () =>
    track(RESERVED_SOURCES.toolway, "list_connections", () => {
      const views = listSourceViews(organizationId);
      return toToolResponse(views.error ? views : ok(views.data.map(redactView)));
    }),
  );

  server.registerTool(
    "search_tools",
    {
      description: TOOL_DESCRIPTIONS.searchTools,
      inputSchema: {
        query: z.string().optional(),
        source: z.string().optional(),
        limit: z.number().int().positive().optional(),
      },
    },
    (input) =>
      track(RESERVED_SOURCES.toolway, "search_tools", async () =>
        toToolResponse(await searchTools(organizationId, input)),
      ),
  );

  server.registerTool(
    "get_server_instructions",
    { description: TOOL_DESCRIPTIONS.getServerInstructions, inputSchema: { source: z.string().trim().min(1) } },
    ({ source }) =>
      track(RESERVED_SOURCES.toolway, "get_server_instructions", async () => {
        const result = await getServerInstructions({ organizationId, name: source });
        return toToolResponse(result.error ? result : ok({ source, instructions: result.data }));
      }),
  );

  server.registerTool(
    "call_tool",
    {
      description: TOOL_DESCRIPTIONS.callTool,
      inputSchema: { name: z.string(), args: z.record(z.string(), z.unknown()).optional() },
    },
    async ({ name, args }) => {
      const tool = await findTool(organizationId, name);
      if (tool.error) return toToolResponse(tool);
      return toToolResponse(await callTrackedTool(caller, tool.data, args ?? {}));
    },
  );

  server.registerTool(
    "execute",
    { description: TOOL_DESCRIPTIONS.execute, inputSchema: { code: z.string() } },
    async ({ code }) => toToolResponse(await runCode(caller, code)),
  );

  server.registerTool(
    "search_context",
    { description: TOOL_DESCRIPTIONS.searchContext, inputSchema: contextSearchSchema.shape },
    (input) =>
      track(RESERVED_SOURCES.toolway, "search_context", () => toToolResponse(searchContext(organizationId, input))),
  );

  server.registerTool(
    "read_memory",
    { description: TOOL_DESCRIPTIONS.readMemory, inputSchema: { slug: memorySlugSchema } },
    ({ slug }) => track(RESERVED_SOURCES.memories, slug, () => toToolResponse(findMemory(organizationId, slug))),
  );

  server.registerTool(
    "write_memory",
    {
      description: TOOL_DESCRIPTIONS.writeMemory,
      inputSchema: memoryWriteSchema.shape,
    },
    (input) => track(RESERVED_SOURCES.memories, input.slug, () => toToolResponse(writeMemory(organizationId, input))),
  );

  server.registerTool(
    "import_memory",
    {
      description: TOOL_DESCRIPTIONS.importMemory,
      inputSchema: {
        items: z
          .array(
            z.object({
              slug: z.string(),
              body: z.string(),
              name: z.string().optional(),
              description: z.string().optional(),
              type: z.string().optional(),
              createdAt: z.string().optional(),
            }),
          )
          .min(1)
          .max(MEMORY_IMPORT_TOOL_LIMIT),
      },
    },
    ({ items }) =>
      track(RESERVED_SOURCES.memories, "import_memory", () =>
        toToolResponse(ok(importMemoryItems(organizationId, items))),
      ),
  );

  server.registerTool(
    "read_skill",
    { description: TOOL_DESCRIPTIONS.readSkill, inputSchema: { slug: skillSlugSchema } },
    ({ slug }) => track(RESERVED_SOURCES.skills, slug, () => toToolResponse(findSkill(organizationId, slug))),
  );

  server.registerTool(
    "read_skill_file",
    { description: TOOL_DESCRIPTIONS.readSkillFile, inputSchema: { slug: skillSlugSchema, path: z.string().min(1) } },
    ({ slug, path }) =>
      track(RESERVED_SOURCES.skills, slug, () => toToolResponse(findSkillFile(organizationId, slug, path))),
  );

  server.registerTool(
    "write_skill",
    { description: TOOL_DESCRIPTIONS.writeSkill, inputSchema: skillWriteSchema.shape },
    (input) => track(RESERVED_SOURCES.skills, input.slug, () => toToolResponse(writeSkill(organizationId, input))),
  );

  server.registerTool(
    "write_skill_file",
    {
      description: TOOL_DESCRIPTIONS.writeSkillFile,
      inputSchema: { slug: skillSlugSchema, ...skillFileSchema.shape },
    },
    ({ slug, ...file }) =>
      track(RESERVED_SOURCES.skills, slug, () => toToolResponse(writeSkillFile(organizationId, slug, file))),
  );

  return server;
};
