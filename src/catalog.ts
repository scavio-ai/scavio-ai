/**
 * Every Scavio endpoint as AI SDK tools, from the tool list bundled with the `scavio` package
 * (`client.tools`).
 *
 *   const result = await generateText({ model, tools: await scavioAgentTools(), prompt });
 *   const result = await generateText({ model, tools: await scavioPlatformTools(["costco", "walmart"]), prompt });
 *
 * Searching and reading a tool's details are free; calling a tool bills that endpoint's credits.
 */
import { jsonSchema, tool, type Tool } from "ai";
import { Scavio, type ScavioConfig } from "scavio";

export interface ScavioCatalogConfig extends ScavioConfig {
  /** An existing Scavio client to use instead of one built from `apiKey`. */
  client?: Scavio;
}

type Schema = Record<string, unknown> & { properties?: Record<string, unknown>; required?: string[] };

function scavioClient(config: ScavioCatalogConfig): Scavio {
  if (config.client) return config.client;
  const { client: _ignored, ...rest } = config;
  return new Scavio(rest);
}

function catalogTool(description: string, schema: Schema, run: (input: Record<string, unknown>) => Promise<Record<string, unknown>>): Tool {
  return tool({
    description,
    inputSchema: jsonSchema<Record<string, unknown>>({ ...schema, type: "object", properties: schema.properties ?? {} } as Parameters<typeof jsonSchema>[0]),
    execute: async (input: Record<string, unknown>) => {
      try {
        return await run(input ?? {});
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    },
  });
}

/** Catalog name to tool key: prefixed so it cannot clash, hyphens made underscores. */
export function scavioToolName(name: string): string {
  return `scavio_${name.replaceAll("-", "_")}`;
}

/**
 * search_tools, get_tool_details and call_tool: three tools that give a model every Scavio
 * endpoint. The model describes the data it needs, reads the inputs of the tool it picked and
 * calls it. An input the API refuses returns the tool's schema and is not charged.
 */
export async function scavioAgentTools(config: ScavioCatalogConfig = {}): Promise<Record<string, Tool>> {
  const client = scavioClient(config);
  const specs = (await client.tools.agentTools("json_schema")) as { name: string; description: string; parameters: Schema }[];
  return Object.fromEntries(specs.map((s) => [s.name, catalogTool(s.description, s.parameters, (input) => client.tools.runAgentTool(s.name, input))]));
}

/**
 * Every endpoint of the named platforms as its own tool, e.g. `["costco", "walmart"]`. Keys are
 * `scavio_<platform>_<endpoint>` (`scavio_costco_gas`); descriptions state the credit cost and the
 * input schema is the endpoint's own JSON Schema. Keep the list short: every tool's definition is
 * sent to the model on every step.
 */
export async function scavioPlatformTools(platforms: string | readonly string[], config: ScavioCatalogConfig = {}): Promise<Record<string, Tool>> {
  const client = scavioClient(config);
  const defs = (await client.tools.definitions({ platforms, format: "json_schema" })) as { name: string; description: string; parameters: Schema }[];
  return Object.fromEntries(defs.map((d) => [scavioToolName(d.name), catalogTool(d.description, d.parameters, (input) => client.tools.call(d.name, input))]));
}
