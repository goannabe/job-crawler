import { describe, expect, it } from "@jest/globals";
import { sourceEnvStatus } from "./source-env";

describe("sourceEnvStatus", () => {
  it("lists missing variables with the queue runner", () => {
    expect(sourceEnvStatus("reed", ["REED_API_KEY"], {}, "queue")).toEqual({
      missing: ["REED_API_KEY"],
      remote: false,
    });
    expect(sourceEnvStatus("reed", ["REED_API_KEY"], { REED_API_KEY: "k" }, "queue")).toEqual({
      missing: [],
      remote: false,
    });
  });

  it("does not check the key on the web side when crawls run on GitHub Actions", () => {
    expect(sourceEnvStatus("reed", ["REED_API_KEY"], {}, "github")).toEqual({
      missing: [],
      remote: true,
    });
  });

  it("shows nothing for sources that need no key", () => {
    expect(sourceEnvStatus("greenhouse", [], {}, "github")).toEqual({ missing: [], remote: false });
  });

  it("still checks Apify on the web side in github mode", () => {
    expect(sourceEnvStatus("apify", ["APIFY_TOKEN"], {}, "github")).toEqual({
      missing: ["APIFY_TOKEN"],
      remote: false,
    });
  });
});
