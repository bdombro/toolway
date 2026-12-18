import {
  addSourceAccountSchema,
  callSourceToolSchema,
  createSourceSchema,
  detectSourceAuthSchema,
  importSourcesSchema,
  listSourcesSchema,
  ok,
  updateSourceSchema,
} from "@toolway/shared";
import { Hono } from "hono";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { callSourceTool, listSourceTools } from "@/modules/connectors/services/connection.service";
import { startLogin } from "@/modules/oauth/services/oauth.service";
import { detectSourceAuth } from "@/modules/sources/services/auth-detection.service";
import {
  addSourceAccount,
  createSource,
  findSourceView,
  importSources,
  listSourceViews,
  removeSource,
  summarizeSources,
  testSource,
  updateSource,
} from "@/modules/sources/services/source.service";
import { redactView } from "@/modules/sources/utils/redact-config";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const sourcesRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", listSourcesSchema), (c) => {
    const views = listSourceViews(c.var.organizationId, c.req.valid("query").status);
    return respond(c, views.error || c.var.authMethod !== "api_key" ? views : ok(views.data.map(redactView)));
  })
  .post("/", validate("json", createSourceSchema), async (c) =>
    respond(c, await createSource(c.var.organizationId, c.req.valid("json")), 201),
  )
  .get("/summary", (c) => respond(c, summarizeSources(c.var.organizationId)))
  .post("/import", validate("json", importSourcesSchema), async (c) =>
    respond(c, await importSources(c.var.organizationId, c.req.valid("json"))),
  )
  .post("/detect-auth", validate("json", detectSourceAuthSchema), async (c) =>
    respond(c, await detectSourceAuth(c.req.valid("json").url)),
  )
  .get("/:name", (c) => {
    const view = findSourceView({ organizationId: c.var.organizationId, name: c.req.param("name") });
    return respond(c, view.error || c.var.authMethod !== "api_key" ? view : ok(redactView(view.data)));
  })
  .get("/:name/tools", async (c) =>
    respond(c, await listSourceTools({ organizationId: c.var.organizationId, name: c.req.param("name") })),
  )
  .post("/:name/tools/:tool/call", validate("json", callSourceToolSchema), async (c) =>
    respond(
      c,
      await callSourceTool(
        { organizationId: c.var.organizationId, apiKeyId: c.var.apiKeyId },
        c.req.param("name"),
        c.req.param("tool"),
        c.req.valid("json").args,
      ),
    ),
  )
  .patch("/:name", validate("json", updateSourceSchema), async (c) =>
    respond(
      c,
      await updateSource(
        { organizationId: c.var.organizationId, name: c.req.param("name") },
        c.req.valid("json"),
      ),
    ),
  )
  .delete("/:name", async (c) =>
    respond(c, await removeSource({ organizationId: c.var.organizationId, name: c.req.param("name") })),
  )
  .post("/:name/accounts", validate("json", addSourceAccountSchema), async (c) =>
    respond(
      c,
      await addSourceAccount(
        { organizationId: c.var.organizationId, name: c.req.param("name") },
        c.req.valid("json").name,
      ),
      201,
    ),
  )
  .post("/:name/test", async (c) =>
    respond(c, await testSource({ organizationId: c.var.organizationId, name: c.req.param("name") })),
  )
  .post("/:name/oauth", async (c) =>
    respond(c, await startLogin({ organizationId: c.var.organizationId, name: c.req.param("name") })),
  );
