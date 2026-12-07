import type { z } from "zod";
import type { CatalogAuth } from "../catalog/catalog.types";
import type {
  callSourceToolSchema,
  createSourceSchema,
  detectSourceAuthSchema,
  googleConfigSchema,
  googleServiceSchema,
  importedOAuthSchema,
  importSourceSchema,
  importSourcesSchema,
  listSourcesSchema,
  mcpRemoteConfigSchema,
  oauthClientSchema,
  openApiConfigSchema,
  sourceAuthKindSchema,
  sourceConfigSchema,
  sourceStatusSchema,
  stdioConfigSchema,
  updateSourceSchema,
} from "./source.schema";

export type SourceConfig = z.infer<typeof sourceConfigSchema>;
export type McpRemoteConfig = z.infer<typeof mcpRemoteConfigSchema>;
export type StdioConfig = z.infer<typeof stdioConfigSchema>;
export type OpenApiConfig = z.infer<typeof openApiConfigSchema>;
export type GoogleConfig = z.infer<typeof googleConfigSchema>;
export type GoogleService = z.infer<typeof googleServiceSchema>;
export type SourceKind = SourceConfig["kind"];
export type SourceStatus = z.infer<typeof sourceStatusSchema>;
export type CreateSourceInput = z.infer<typeof createSourceSchema>;
export type UpdateSourceInput = z.infer<typeof updateSourceSchema>;
export type ImportSourcesInput = z.infer<typeof importSourcesSchema>;
export type ImportSourceInput = z.infer<typeof importSourceSchema>;
export type OAuthClientInput = z.infer<typeof oauthClientSchema>;
export type ImportedOAuthInput = z.infer<typeof importedOAuthSchema>;
export type ListSourcesInput = z.infer<typeof listSourcesSchema>;
export type CallSourceToolInput = z.infer<typeof callSourceToolSchema>;
export type SourceAuthKind = z.infer<typeof sourceAuthKindSchema>;
export type DetectSourceAuthInput = z.infer<typeof detectSourceAuthSchema>;

export interface SourceView {
  name: string;
  config: SourceConfig;
  status: SourceStatus;
  error: string | null;
  toolCount: number;
  enabled: boolean;
  connectedAt: string | null;
  updatedAt: string;
  icon: string | null;
  auth: CatalogAuth | null;
  tokenUrl: string | null;
  oauthClientId: string | null;
  oauthClientScopes: string[];
  google?: GoogleAccountView;
}

export interface GoogleAccountView {
  email: string | null;
  grantedServices: GoogleService[];
}

export interface OAuthStartView {
  authorizationUrl: string | null;
}

export interface SkippedSourceView {
  name: string;
  reason: string;
}

export interface ImportView {
  imported: string[];
  connected: string[];
  skipped: SkippedSourceView[];
}

export interface SourcesSummaryView {
  total: number;
  tools: number;
  attention: number;
}

export interface SourceAuthDetectionView {
  auth: SourceAuthKind;
}

export interface SourceToolView {
  /** Name on the source server. */
  name: string;
  /** Gateway-qualified name. */
  fullName: string;
  /** Description supplied by the source. */
  description: string;
  /** JSON Schema for the tool arguments. */
  inputSchema: Record<string, unknown>;
  /** JSON Schema for structured output, when the source declares one. */
  outputSchema?: Record<string, unknown>;
}

export interface SourceMetaView {
  /** Negotiated MCP protocol version, if known. */
  protocolVersion: string | null;
  /** Transport used to reach the source. */
  transport: string | null;
  /** Source-reported server name. */
  serverName: string | null;
  /** Source-reported server version. */
  serverVersion: string | null;
  /** Capabilities advertised by the source. */
  capabilities: string[];
}

export interface SourceToolsView {
  /** Handshake metadata, when available. */
  meta: SourceMetaView | null;
  /** Source-reported instructions, when available. */
  instructions: string | null;
  /** Tools exposed by this source. */
  tools: SourceToolView[];
}
