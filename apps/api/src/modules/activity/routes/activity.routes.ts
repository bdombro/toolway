import { activityCallsSchema, activityRangeSchema, ok, toolSearchSchema } from "@toolway/shared";
import { Hono } from "hono";
import { describeOnboarding, listActivityCalls, summarizeActivity } from "@/modules/activity/services/activity.service";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { findTool } from "@/modules/connectors/services/connection.service";
import { searchTools } from "@/modules/gateway/services/search.service";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const activityRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/summary", validate("query", activityRangeSchema), (c) =>
    respond(c, summarizeActivity(c.var.organizationId, c.req.valid("query").days)),
  )
  .get("/calls", validate("query", activityCallsSchema), (c) =>
    respond(c, listActivityCalls(c.var.organizationId, c.req.valid("query"))),
  );

export const onboardingRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", (c) => respond(c, describeOnboarding(c.var.organizationId)));

export const toolsRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", toolSearchSchema), async (c) =>
    respond(c, await searchTools(c.var.organizationId, c.req.valid("query"))),
  )
  .get("/:target", async (c) => {
    const name = c.req.param("target");
    const tool = await findTool(c.var.organizationId, name);
    if (tool.error) return respond(c, tool);
    return respond(
      c,
      ok({
        name,
        description: tool.data.description,
        inputSchema: tool.data.inputSchema,
        ...(tool.data.outputSchema ? { outputSchema: tool.data.outputSchema } : {}),
      }),
    );
  });
