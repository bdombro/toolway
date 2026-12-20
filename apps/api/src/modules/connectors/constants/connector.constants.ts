import type { HttpVerb } from "@/modules/connectors/types/connector.types";

export const CLIENT_INFO = {
  /** Client name announced to connected MCP servers. */
  name: "toolway",
  /** Client version announced to connected MCP servers. */
  version: "0.6.12",
};

/** Probes for modern MCP and lets the SDK negotiate with existing servers. */
export const MCP_VERSION_NEGOTIATION = { mode: "auto" } as const;

export const OPENAPI_VERBS: HttpVerb[] = ["get", "post", "put", "patch", "delete"];

export const ERROR_BODY_PREVIEW = 500;
