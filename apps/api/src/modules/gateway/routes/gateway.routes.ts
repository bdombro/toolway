import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { createGatewayServer } from "@/modules/gateway/mcp/gateway.server";
import type { AppEnv } from "@/shared/types/app.types";

/** Serve MCP with the organization and key verified for this request. */
export const gatewayRoutes = new Hono<AppEnv>().all("/", requireOrganization, (c) => {
  const { organizationId, apiKeyId } = c.var;
  const handler = createMcpHandler(() => createGatewayServer({ organizationId, apiKeyId }));
  return handler.fetch(c.req.raw);
});
