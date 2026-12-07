import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import type { SourceToolView, SourceView } from "@toolway/shared";
import { motion } from "motion/react";
import { useId, useState } from "react";
import { AnimatedHeight } from "@/components/layout/animated-height";
import { Button } from "@/components/ui/action/button";
import { CopyButton } from "@/components/ui/action/copy-button";
import { Skeleton } from "@/components/ui/display/skeleton";
import { SearchField } from "@/components/ui/form/search-field";
import { useT } from "@/lib/i18n";
import { sourceToolsQuery } from "@/modules/sources/api/sources.api";
import { isAgentLocal } from "@/modules/sources/utils/agent-local";

const FILTER_THRESHOLD = 8;

/** Display summary of one JSON Schema property. */
interface SchemaParam {
  /** Field name in the tool arguments. */
  name: string;
  /** Human-readable schema type. */
  type: string;
  /** Whether the field must be provided. */
  required: boolean;
  /** Server-provided explanation when available. */
  description?: string;
}

/** Formats enum, union, array, and primitive argument types for display. */
const formatSchemaType = (schema: Record<string, unknown>): string => {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  }
  const union = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(union)) {
    const parts = [
      ...new Set(
        union
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map(formatSchemaType)
          .filter(Boolean),
      ),
    ];
    if (parts.length > 0) return parts.join(" | ");
  }
  if (schema.type === "array") {
    const items = schema.items;
    if (items && typeof items === "object" && !Array.isArray(items)) {
      const inner = formatSchemaType(items as Record<string, unknown>);
      return inner.includes(" | ") ? `(${inner})[]` : `${inner}[]`;
    }
    return "array";
  }
  if (Array.isArray(schema.type)) return [...new Set(schema.type.map(String))].join(" | ");
  if (typeof schema.type === "string") return schema.type;
  return "any";
};

/** Summarizes schema properties without replacing the original schema. */
const extractParams = (schema: Record<string, unknown>): SchemaParam[] => {
  const properties = schema.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return [];
  const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
  return Object.entries(properties).map(([name, raw]) => {
    const prop = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    return {
      name,
      type: formatSchemaType(prop),
      required: required.has(name),
      description:
        typeof prop.description === "string" && prop.description.trim() ? prop.description.trim() : undefined,
    };
  });
};

/** Inputs for an expandable tool card. */
interface SourceToolCardProps {
  /** Tool and public input/output schemas exposed by the connection. */
  tool: SourceToolView;
}

function SourceToolCard({ tool }: SourceToolCardProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [showInputSchema, setShowInputSchema] = useState(false);
  const [showOutputSchema, setShowOutputSchema] = useState(false);
  const contentId = useId();
  const params = extractParams(tool.inputSchema);
  const outputParams = tool.outputSchema ? extractParams(tool.outputSchema) : [];
  const description = tool.description.trim();

  return (
    <section className="rounded-xl bg-card p-4 sm:p-5">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls={contentId}
          className="flex min-w-0 flex-1 items-start gap-2 text-left transition-colors duration-200 hover:text-muted-foreground"
        >
          <motion.span
            animate={{ rotate: open ? 0 : -90 }}
            transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
            className="mt-1 flex shrink-0"
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={15} strokeWidth={1.8} className="text-muted-foreground" />
          </motion.span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h3 className="truncate font-mono text-sm font-semibold text-foreground">{tool.name}</h3>
            {!open && description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
          </div>
        </button>
        <CopyButton value={tool.fullName} label={t("sources.toolsSection.copyName", { name: tool.fullName })} />
      </div>

      <AnimatedHeight>
        {open && (
          <div id={contentId} className="mt-3 flex flex-col gap-3 border-t border-border/60 pt-3">
            {description && (
              <p className="text-[13px] whitespace-pre-wrap text-pretty text-muted-foreground">{description}</p>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {params.length > 0 ? t("sources.toolsSection.parameters") : t("sources.toolsSection.noParameters")}
                </span>
                <button
                  type="button"
                  onClick={() => setShowInputSchema((current) => !current)}
                  className="text-xs text-muted-foreground transition-colors duration-200 hover:text-foreground"
                >
                  {showInputSchema ? t("sources.toolsSection.hideSchema") : t("sources.toolsSection.showSchema")}
                </button>
              </div>

              {params.length > 0 && (
                <dl className="flex flex-col divide-y divide-border/50 rounded-lg bg-muted/40 px-3">
                  {params.map((param) => (
                    <div key={param.name} className="flex flex-col gap-1 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <dt className="font-mono text-xs font-medium text-foreground">{param.name}</dt>
                        <span className="font-mono text-[11px] text-muted-foreground">{param.type}</span>
                        {param.required && (
                          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                            {t("sources.toolsSection.required")}
                          </span>
                        )}
                      </div>
                      {param.description && (
                        <dd className="text-xs text-pretty text-muted-foreground">{param.description}</dd>
                      )}
                    </div>
                  ))}
                </dl>
              )}

              {showInputSchema && (
                <pre className="max-h-64 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[11px] text-foreground">
                  {JSON.stringify(tool.inputSchema, null, 2)}
                </pre>
              )}
            </div>

            {tool.outputSchema && (
              <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t("sources.toolsSection.output")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowOutputSchema((current) => !current)}
                    className="text-xs text-muted-foreground transition-colors duration-200 hover:text-foreground"
                  >
                    {showOutputSchema
                      ? t("sources.toolsSection.hideOutputSchema")
                      : t("sources.toolsSection.showOutputSchema")}
                  </button>
                </div>

                {outputParams.length > 0 && (
                  <dl className="flex flex-col divide-y divide-border/50 rounded-lg bg-muted/40 px-3">
                    {outputParams.map((param) => (
                      <div key={param.name} className="flex flex-col gap-1 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <dt className="font-mono text-xs font-medium text-foreground">{param.name}</dt>
                          <span className="font-mono text-[11px] text-muted-foreground">{param.type}</span>
                          {param.required && (
                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                              {t("sources.toolsSection.required")}
                            </span>
                          )}
                        </div>
                        {param.description && (
                          <dd className="text-xs text-pretty text-muted-foreground">{param.description}</dd>
                        )}
                      </div>
                    ))}
                  </dl>
                )}

                {showOutputSchema && (
                  <pre className="max-h-64 overflow-auto rounded-lg bg-muted/60 p-3 font-mono text-[11px] text-foreground">
                    {JSON.stringify(tool.outputSchema, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </AnimatedHeight>
    </section>
  );
}

/** Inputs for the connector metadata and tool list. */
interface SourceToolsSectionProps {
  /** Connection being inspected. */
  source: SourceView;
}

/** Shows the handshake, instructions, and tools for a connection. */
export function SourceToolsSection({ source }: SourceToolsSectionProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const local = isAgentLocal(source);
  const canFetch = source.enabled && source.status !== "needs_auth" && source.status !== "error";

  const { data, isLoading, isError, refetch } = useQuery({
    ...sourceToolsQuery(source.name),
    enabled: canFetch,
  });

  const notice = !source.enabled
    ? t("sources.toolsSection.paused")
    : local
      ? t("sources.toolsSection.agentLocal")
      : source.status === "needs_auth"
        ? t("sources.toolsSection.needsAuth")
        : source.status === "error"
          ? t("sources.toolsSection.error")
          : null;

  const tools = data?.tools;
  const meta = data?.meta ?? null;
  const instructions = data?.instructions ?? null;
  const isMcpKind = source.config.kind === "mcp" || source.config.kind === "stdio";
  const showMeta = !notice && !isError && (isLoading ? isMcpKind : Boolean(meta) || Boolean(instructions) || isMcpKind);
  const transportLabel =
    meta?.transport === "streamable-http" || meta?.transport === "sse" || meta?.transport === "stdio"
      ? t(`sources.meta.transports.${meta.transport}`)
      : meta?.transport;
  const serverLabel = meta?.serverName
    ? meta.serverVersion
      ? `${meta.serverName} ${meta.serverVersion}`
      : meta.serverName
    : null;

  const trimmed = query.trim().toLowerCase();
  const filtered = tools
    ? trimmed
      ? tools.filter(
          (tool) => tool.name.toLowerCase().includes(trimmed) || tool.description.toLowerCase().includes(trimmed),
        )
      : tools
    : [];

  return (
    <div className="flex flex-col gap-4 pt-1">
      {showMeta && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t("sources.meta.title")}</h2>
          {isLoading ? (
            <Skeleton className="h-28 rounded-xl" />
          ) : (
            <div className="flex flex-col gap-4 rounded-xl bg-card p-4 sm:p-5">
              {meta && (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-[13px]">
                  {meta.protocolVersion && (
                    <>
                      <dt className="text-muted-foreground">{t("sources.meta.protocol")}</dt>
                      <dd className="truncate font-mono text-xs font-medium">{meta.protocolVersion}</dd>
                    </>
                  )}
                  {serverLabel && (
                    <>
                      <dt className="text-muted-foreground">{t("sources.meta.server")}</dt>
                      <dd className="truncate font-medium">{serverLabel}</dd>
                    </>
                  )}
                  {transportLabel && (
                    <>
                      <dt className="text-muted-foreground">{t("sources.meta.transport")}</dt>
                      <dd className="truncate font-medium">{transportLabel}</dd>
                    </>
                  )}
                  {meta.capabilities.length > 0 && (
                    <>
                      <dt className="text-muted-foreground">{t("sources.meta.capabilities")}</dt>
                      <dd className="truncate font-mono text-xs font-medium">{meta.capabilities.join(", ")}</dd>
                    </>
                  )}
                </dl>
              )}

              {(instructions || isMcpKind) && (
                <div className={meta ? "flex flex-col gap-2 border-t border-border/60 pt-3" : "flex flex-col gap-2"}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      {t("sources.serverInstructions.title")}
                    </h3>
                    {instructions && <CopyButton value={instructions} label={t("sources.serverInstructions.copy")} />}
                  </div>
                  {instructions ? (
                    <pre className="max-h-80 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
                      {instructions}
                    </pre>
                  ) : (
                    <p className="text-[13px] text-muted-foreground">{t("sources.serverInstructions.empty")}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            {t("sources.toolsSection.title")}
            <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
              {tools ? tools.length : source.toolCount}
            </span>
          </h2>
          {tools && tools.length > FILTER_THRESHOLD && (
            <SearchField
              value={query}
              onSearch={setQuery}
              placeholder={t("sources.toolsSection.search")}
              delay={120}
              className="sm:w-64"
            />
          )}
        </div>

        {notice ? (
          <p className="rounded-xl bg-card px-4 py-3 text-[13px] text-muted-foreground">{notice}</p>
        ) : isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : isError ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 text-[13px] text-muted-foreground">
            <span>{t("sources.toolsSection.loadError")}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => refetch()}>
              {t("sources.toolsSection.retry")}
            </Button>
          </div>
        ) : !tools || tools.length === 0 ? (
          <p className="rounded-xl bg-card px-4 py-3 text-[13px] text-muted-foreground">
            {t("sources.toolsSection.empty")}
          </p>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl bg-card px-4 py-3 text-[13px] text-muted-foreground">
            {t("sources.toolsSection.noMatches", { query })}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {filtered.map((tool) => (
              <SourceToolCard key={tool.fullName} tool={tool} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
