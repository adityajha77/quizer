import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkText, mergeAi } from "@/lib/extract/ai-client";

const reply = vi.hoisted(() => ({ value: {} as object, sent: null as null | Record<string, unknown> }));
vi.mock("@anthropic-ai/sdk", () => {
  class Err extends Error {}
  class Anthropic {
    static AuthenticationError = Err;
    static PermissionDeniedError = Err;
    static RateLimitError = Err;
    static BadRequestError = Err;
    beta = { messages: { stream: (p: Record<string, unknown>) => ((reply.sent = p), { finalMessage: async () => reply.value }) } };
  }
  return { default: Anthropic };
});
import { GET, POST } from "@/app/api/extract/route";

const post = (body: unknown, headers: Record<string, string> = {}) => POST(new Request("http://localhost/api/extract", { method: "POST", body: JSON.stringify(body), headers }));
const good = { questions: [{ number: 1, question: "Q?", options: ["a", "b"], answers: ["B"], explanation: null }], answerKey: [] };
afterEach(() => vi.unstubAllEnvs());

describe("AI route (mocked service)", () => {
  it("is off without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await GET().json()).toEqual({ enabled: false });
    expect((await post({ text: "x" })).status).toBe(503);
  });
  it("returns questions, and explains refusals, cut-off replies, bad input and other sites", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    reply.value = { stop_reason: "end_turn", parsed_output: good };
    const ok = await post({ text: "1. Q? a) a b) b Ans B" });
    expect(await ok.json()).toEqual(good);
    expect(reply.sent).toMatchObject({ model: "claude-opus-5-6" });
    reply.value = { stop_reason: "refusal", parsed_output: null };
    expect((await post({ text: "x" })).status).toBe(422);
    reply.value = { stop_reason: "max_tokens", parsed_output: null };
    expect((await (await post({ text: "x" })).json()).error).toMatchObject({ code: "incomplete" });
    expect((await post({})).status).toBe(400);
    expect((await post({ text: "x" }, { origin: "https://evil.example", host: "localhost" })).status).toBe(403);
  });
});

describe("AI results", () => {
  it("splits long text between questions", () => {
    const text = Array.from({ length: 200 }, (_, i) => `${i + 1}. Question ${i}?\nA) one\nB) two`).join("\n");
    const parts = chunkText(text, 1000);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => /^\d+\. Question/.test(p) && p.endsWith("B) two"))).toBe(true);
    expect(parts.join("\n")).toBe(text);
  });
  it("joins a key from a later part and flags changed wording", () => {
    const r = mergeAi(
      [
        { questions: [{ number: 1, question: "First one?", options: ["x", "y"], answers: [], explanation: null }, { number: 2, question: "Changed?", options: ["x", "y"], answers: [], explanation: null }], answerKey: [] },
        { questions: [], answerKey: [{ number: 1, answer: "B" }] },
      ],
      "1. First one?\nA) x\nB) y\n2. Second one?\nA) x\nB) y",
    );
    expect(r[0]).toMatchObject({ answer: [1], flags: [] });
    expect(r[1].flags).toEqual(["no-answer", "reworded"]);
  });
});
