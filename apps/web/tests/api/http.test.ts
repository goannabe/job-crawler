import { describe, expect, it } from "@jest/globals";
import { z } from "zod";
import { ApiError, errorResponse, parseId, parseJsonBody, parseQuery } from "@/lib/api/http";

describe("errorResponse", () => {
  it("uses the shared error envelope and omits absent details", async () => {
    const res = errorResponse(404, "not_found", "nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "nope" } });
    const withDetails = errorResponse(400, "invalid_input", "bad", [{ path: "q", message: "x" }]);
    expect((await withDetails.json()).error.details).toEqual([{ path: "q", message: "x" }]);
  });
});

describe("parseQuery", () => {
  const schema = z.object({ n: z.coerce.number().int().optional(), s: z.string().optional() });

  it("coerces values, ignores empty strings and unknown keys, keeps the first duplicate", () => {
    const req = new Request("http://x/?n=4&s=&other=1&n=9");
    expect(parseQuery(req, schema)).toEqual({ n: 4 });
  });

  it("throws a 400 ApiError with per-field details", () => {
    try {
      parseQuery(new Request("http://x/?n=abc"), schema);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).status).toBe(400);
      expect((e as ApiError).details).toEqual([{ path: "n", message: expect.any(String) }]);
    }
  });
});

describe("parseJsonBody", () => {
  const schema = z.object({ a: z.number() });
  const post = (body: string) => new Request("http://x/", { method: "POST", body });

  it("parses valid JSON", async () => {
    expect(await parseJsonBody(post('{"a":1}'), schema)).toEqual({ a: 1 });
  });

  it("distinguishes malformed JSON from schema violations", async () => {
    await expect(parseJsonBody(post("{oops"), schema)).rejects.toMatchObject({
      status: 400,
      code: "invalid_json",
    });
    await expect(parseJsonBody(post('{"a":"x"}'), schema)).rejects.toMatchObject({
      status: 400,
      code: "invalid_input",
    });
  });
});

describe("parseId", () => {
  it("accepts positive integers", () => {
    expect(parseId("42")).toBe(42);
  });

  it.each(["0", "-1", "abc", "1.5", "", "99999999999", "1e3"])("rejects %j", (v) => {
    expect(() => parseId(v)).toThrow(ApiError);
  });
});
