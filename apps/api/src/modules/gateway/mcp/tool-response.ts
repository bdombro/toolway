import type { CallToolResult } from "@modelcontextprotocol/server";
import type { Result } from "@toolway/shared";

/** Encode successful payloads and tool errors as MCP text content. */
export const toToolResponse = (result: Result<unknown>): CallToolResult => {
  const payload = result.error ? { error: result.error } : result.data;
  return {
    content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }],
    ...(result.error ? { isError: true } : {}),
  };
};
