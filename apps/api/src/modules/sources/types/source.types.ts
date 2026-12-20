import type { StoredOAuthClientInformation, StoredOAuthTokens } from "@modelcontextprotocol/client";
import type { OAuthClientInput, SourceConfig, SourceStatus, SourceView } from "@toolway/shared";
import type { GoogleOAuthState } from "@/modules/google/types/google.types";

export interface OAuthState {
  /** Client information used to authorize with the provider. */
  client?: StoredOAuthClientInformation;
  /** Tokens issued by the provider for the source connection. */
  tokens?: StoredOAuthTokens;
  /** Whether the source OAuth credentials were imported. */
  imported?: boolean;
  /** Google-specific authorization state for the source. */
  google?: GoogleOAuthState;
  /** User-supplied OAuth client configuration. */
  customClient?: OAuthClientInput;
}

export interface SourceKey {
  organizationId: string;
  name: string;
}

export interface Source extends SourceKey {
  config: SourceConfig;
  oauth: OAuthState;
  status: SourceStatus;
  error: string | null;
  toolCount: number;
  enabled: boolean;
  updatedAt: string;
}

export interface SourceRow extends Omit<Source, "config" | "oauth" | "enabled"> {
  config: string;
  oauth: string;
  enabled: 0 | 1;
}

export interface SourceViewRow
  extends Omit<SourceView, "config" | "enabled" | "google" | "oauthClientId" | "oauthClientScopes"> {
  config: string;
  oauth: string;
  enabled: 0 | 1;
}

export interface SourceStatusUpdate {
  status: SourceStatus;
  error: string | null;
  toolCount?: number;
}

export interface InstalledSourceRow {
  urlHash: string;
  name: string;
  status: SourceStatus;
}
