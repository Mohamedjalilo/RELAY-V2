import { describe, expect, it } from "vitest";
import { GET, POST } from "../api/transcribe";

const req = (body: unknown, ip = "1.1.1.1") =>
  new Request("http://x/api/transcribe", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

describe("transcribe proxy (no network, no key)", () => {
  it("reports not configured without a key", async () => {
    delete process.env.GEMINI_API_KEY;
    expect((await (await GET()).json()).configured).toBe(false);
    expect((await POST(req({ audio_b64: "AAAA" }))).status).toBe(503);
  });
  it("validates input before calling upstream", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    expect((await POST(req({}))).status).toBe(413);
    expect((await POST(req({ audio_b64: "A".repeat(1_700_000) }))).status).toBe(413);
    expect((await POST(req({ audio_b64: "AAAA", mime_type: "application/zip" }))).status).toBe(415);
    delete process.env.GEMINI_API_KEY;
  });
  it("rate limits one IP", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await POST(req({}, "9.9.9.9"))).status;
    expect(last).toBe(429);
    delete process.env.GEMINI_API_KEY;
  });
});
