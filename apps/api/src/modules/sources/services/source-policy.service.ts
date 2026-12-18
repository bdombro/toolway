import { fail, ok, type Result, type SourceConfig } from "@toolway/shared";
import { env } from "@/config/env";
import { resolvesToPrivateAddress } from "@/modules/sources/utils/private-address";

const urlsOf = (config: SourceConfig) => {
  if (config.kind === "mcp") return [config.url];
  if (config.kind === "openapi")
    return [config.spec, config.baseUrl].filter((url): url is string => Boolean(url && /^https?:\/\//.test(url)));
  return [];
};

export const checkSourcePolicy = async (config: SourceConfig): Promise<Result<null>> => {
  for (const raw of urlsOf(config)) {
    const url = URL.parse(raw);
    if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
      return fail("INVALID_INPUT", `Invalid URL: ${raw}`);
    }
    if (!env.TOOLWAY_ALLOW_PRIVATE_URLS && (await resolvesToPrivateAddress(url.hostname))) {
      return fail(
        "FORBIDDEN",
        `${url.hostname} resolves to a private network address. Allow it with TOOLWAY_ALLOW_PRIVATE_URLS=true.`,
      );
    }
  }
  return ok(null);
};
