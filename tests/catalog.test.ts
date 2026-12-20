import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scavio } from "scavio";

import { scavioAgentTools, scavioPlatformTools } from "../src/index";

type Runnable = { description?: string; inputSchema: { jsonSchema: { required?: string[] } }; execute: (input: unknown, opts: unknown) => Promise<Record<string, unknown>> };
const client = () => new Scavio({ apiKey: "sk_test", maxRequestsPerSecond: 50 });
const opts = { toolCallId: "t1", messages: [] };
const run = (t: unknown, input: Record<string, unknown>) => (t as Runnable).execute(input, opts);

describe("catalog tools", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ data: { ok: true } }) } as Response));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("three agent tools reach every endpoint", async () => {
    const tools = await scavioAgentTools({ client: client() });
    expect(Object.keys(tools)).toEqual(["search_tools", "get_tool_details", "call_tool"]);
    const found = await run(tools.search_tools, { query: "etsy ceramic mug" });
    expect((found.tools as { name: string }[])[0]!.name).toBe("etsy_search");
    expect(JSON.stringify(await run(tools.call_tool, { name: "etsy_search" }))).toMatch(/needs query/);
    expect(fetch).not.toHaveBeenCalled();
    await run(tools.call_tool, { name: "etsy_search", arguments: { query: "mug" } });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("https://api.scavio.dev/api/v1/etsy/search");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ query: "mug" });
  });

  it("platform tools: one per endpoint, prefixed, priced", async () => {
    const tools = await scavioPlatformTools(["costco", "Home Depot"], { client: client() });
    expect(Object.keys(tools)).toEqual(expect.arrayContaining(["scavio_costco_gas", "scavio_homedepot_clearance"]));
    expect(Object.keys(tools).every((k) => k.startsWith("scavio_") && !k.includes("-"))).toBe(true);
    const clearance = tools.scavio_homedepot_clearance as unknown as Runnable;
    expect(clearance.description).toMatch(/credit/);
    expect(clearance.inputSchema.jsonSchema.required).toContain("store_id");
    await run(clearance, { store_id: "1103" });
    expect(vi.mocked(fetch).mock.calls.at(-1)![0]).toBe("https://api.scavio.dev/api/v1/homedepot/clearance");
  });

  it("errors come back as data", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    const tools = await scavioPlatformTools("homedepot", { client: client() });
    expect(String((await run(tools.scavio_homedepot_clearance, { store_id: "1" })).error)).toMatch(/network down/);
  });

  it("unknown platform fails loudly", async () => {
    await expect(scavioPlatformTools("not-a-site", { client: client() })).rejects.toThrow(/Unknown platform/);
  });
});
