import { describe, expect, it } from "@jest/globals";
import * as route from "@/app/api/[...path]/route";

describe("unknown API paths", () => {
  it("answer every method with the standard JSON 404", async () => {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const) {
      const res = await route[method]();
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toMatch(/json/);
      if (method !== "HEAD") {
        const body = await res.json();
        expect(body.error.code).toBe("not_found");
        expect(typeof body.error.message).toBe("string");
      }
    }
  });
});
