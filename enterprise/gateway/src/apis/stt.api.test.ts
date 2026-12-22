import { describe, expect, it } from "vitest";
import { GroqSttApi, SpeachesSttApi } from "./stt.api";

function getClientMaxRetries(api: GroqSttApi | SpeachesSttApi): number {
  return (api as unknown as { client: { maxRetries: number } }).client
    .maxRetries;
}

describe("STT clients", () => {
  it("disables SDK retries for Groq", () => {
    const api = new GroqSttApi({
      apiKey: "",
      model: "whisper-large-v3",
    });

    expect(getClientMaxRetries(api)).toBe(0);
  });

  it("disables SDK retries for Speaches", () => {
    const api = new SpeachesSttApi({
      url: "http://localhost:8000",
      apiKey: "",
      model: "whisper",
    });

    expect(getClientMaxRetries(api)).toBe(0);
  });
});
