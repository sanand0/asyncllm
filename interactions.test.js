import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { asyncLLM } from "./asyncllm.js";

async function startSseServer() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const file = await readFile(`samples${url.pathname}`);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(file);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

describe("Gemini Interactions streaming (spec)", () => {
  /** @type {{ baseUrl: string, close: () => Promise<void> }} */
  let sse;

  beforeAll(async () => {
    sse = await startSseServer();
  });

  afterAll(async () => {
    await sse.close();
  });

  it("streams text deltas and yields a completion chunk for metadata", async () => {
    const results = [];
    for await (const item of asyncLLM(`${sse.baseUrl}/gemini-interactions-stream.txt`)) results.push(item);

    expect(results.length).toBe(3);
    expect(results.map((r) => r.content)).toEqual(["Quantum ", "Quantum entanglement.", "Quantum entanglement."]);
    expect(results.at(-1)?.message?.event_type).toBe("interaction.complete");
    expect(results.at(-1)?.message?.interaction?.usage?.total_tokens).toBe(42);
  });

  it("yields function_call deltas as tools[] and still yields completion for metadata", async () => {
    const results = [];
    for await (const item of asyncLLM(`${sse.baseUrl}/gemini-interactions-tools-stream.txt`)) results.push(item);

    expect(results.length).toBe(3);
    expect(results[0]?.content).toBe("Let me check. ");
    expect(results[1]?.content).toBe("Let me check. ");
    expect(results[1]?.tools).toEqual([{ name: "get_weather", id: "call_1", args: '{"location":"Paris"}' }]);
    expect(results[2]?.message?.event_type).toBe("interaction.complete");
    expect(results[2]?.message?.interaction?.usage?.total_tokens).toBe(117);
  });
});
