import { fail, ok, type Result, type SourceToolsView } from "@toolway/shared";
import { connectMcpRemote, connectStdio } from "@/modules/connectors/clients/mcp.client";
import { connectOpenApi } from "@/modules/connectors/clients/openapi.client";
import type { Connection, Tool, ToolArgs } from "@/modules/connectors/types/connector.types";
import { SOURCE_RETRY_COOLDOWN_MS } from "@/modules/gateway/constants/gateway.constants";
import { callTrackedTool } from "@/modules/gateway/services/tool-call.service";
import type { GatewayCaller } from "@/modules/gateway/types/gateway.types";
import { connectGoogle } from "@/modules/google/clients/google.client";
import { findSource, listSources, updateStatus } from "@/modules/sources/repositories/source.repository";
import type { Source, SourceKey } from "@/modules/sources/types/source.types";

const live = new Map<string, Connection>();

const liveKey = ({ organizationId, name }: SourceKey) => `${organizationId}/${name}`;

// Errored sources wait out the cooldown before background listing reconnects them.
const coolingDown = (source: Source) =>
  source.status === "error" && Date.now() - Date.parse(source.updatedAt) < SOURCE_RETRY_COOLDOWN_MS;

const open = (source: Source): Promise<Result<Connection>> => {
  if (source.config.kind === "openapi") return connectOpenApi(source, source.config);
  if (source.config.kind === "stdio") return connectStdio(source, source.config);
  if (source.config.kind === "google") return connectGoogle(source, source.config);
  return connectMcpRemote(source, source.config);
};

export const disconnectSource = async (key: SourceKey): Promise<void> => {
  const connection = live.get(liveKey(key));
  live.delete(liveKey(key));
  await connection?.close().catch(() => {});
};

export const connectSource = async (key: SourceKey): Promise<Result<Connection>> => {
  await disconnectSource(key);
  const source = findSource(key);
  if (source.error) return source;
  const connection = await open(source.data);
  if (connection.error) {
    updateStatus(key, {
      status: connection.error.code === "NEEDS_AUTH" ? "needs_auth" : "error",
      error: connection.error.message,
    });
    return connection;
  }
  live.set(liveKey(key), connection.data);
  updateStatus(key, { status: "ok", error: null, toolCount: connection.data.tools.length });
  return connection;
};

export const listLiveTools = async (organizationId: string): Promise<Result<Tool[]>> => {
  const sources = listSources(organizationId);
  if (sources.error) return sources;
  const enabled = sources.data.filter((source) => source.enabled);
  await Promise.all(
    enabled
      .filter((source) => !live.has(liveKey(source)) && source.status !== "needs_auth" && !coolingDown(source))
      .map((source) => connectSource(source)),
  );
  return ok(
    enabled.filter((source) => !coolingDown(source)).flatMap((source) => live.get(liveKey(source))?.tools ?? []),
  );
};

/** Discovery must not reconnect paused or unavailable sources. */
const discoveryConnection = async (source: Source): Promise<Result<Connection>> => {
  if (!source.enabled) return fail("CONNECTION_FAILED", `Connection "${source.name}" is paused.`);
  if (source.status === "needs_auth") return fail("NEEDS_AUTH");
  if (source.status === "error") return fail("CONNECTION_FAILED", source.error ?? undefined);
  const connection = live.get(liveKey(source));
  return connection ? ok(connection) : connectSource(source);
};

/** Only a reachable source can report that it supplied no instructions. */
export const getServerInstructions = async (key: SourceKey): Promise<Result<string | null>> => {
  const source = findSource(key);
  if (source.error) return source;
  const connection = await discoveryConnection(source.data);
  return connection.error ? connection : ok(connection.data.instructions ?? null);
};

export const listSourceTools = async (key: SourceKey): Promise<Result<SourceToolsView>> => {
  const source = findSource(key);
  if (source.error) return source;
  const connected = await discoveryConnection(source.data);
  if (connected.error) return ok({ meta: null, instructions: null, tools: [] });
  const connection = connected.data;
  return ok({
    meta: connection.meta ?? null,
    instructions: connection.instructions ?? null,
    tools: connection.tools.map(({ name, source: sourceName, description, inputSchema, outputSchema }) => ({
      name,
      fullName: `${sourceName}.${name}`,
      description,
      inputSchema,
      ...(outputSchema ? { outputSchema } : {}),
    })),
  });
};

export const findTool = async (organizationId: string, fullName: string): Promise<Result<Tool>> => {
  const separator = fullName.indexOf(".");
  if (separator < 1) return fail("TOOL_NOT_FOUND", `Use the full source.tool name (got "${fullName}").`);
  const key = { organizationId, name: fullName.slice(0, separator) };
  const toolName = fullName.slice(separator + 1);
  if (!live.has(liveKey(key))) {
    const connected = await connectSource(key);
    if (connected.error) return connected;
  }
  const tool = live.get(liveKey(key))?.tools.find((candidate) => candidate.name === toolName);
  return tool ? ok(tool) : fail("TOOL_NOT_FOUND", `Tool "${fullName}" not found. Use search_tools.`);
};

export const callSourceTool = async (
  caller: GatewayCaller,
  name: string,
  toolName: string,
  args: ToolArgs,
): Promise<Result<unknown>> => {
  const source = findSource({ organizationId: caller.organizationId, name });
  if (source.error) return source;
  if (!source.data.enabled) return fail("CONNECTION_FAILED", `Connection "${name}" is paused.`);
  const tool = await findTool(caller.organizationId, `${name}.${toolName}`);
  if (tool.error) return tool;
  return callTrackedTool(caller, tool.data, args);
};
