import { describe, expect, it } from "@jest/globals";
import { APIFY_PROFILES } from "@ujc/core/adapters";
import { apifyConfigured, sourceEnvStatus } from "./source-env";

describe("sourceEnvStatus", () => {
  it("lists missing variables with the queue runner", () => {
    expect(sourceEnvStatus(["REED_API_KEY"], {}, "queue")).toEqual({
      missing: ["REED_API_KEY"],
      remote: false,
    });
    expect(sourceEnvStatus(["REED_API_KEY"], { REED_API_KEY: "k" }, "queue")).toEqual({
      missing: [],
      remote: false,
    });
  });

  it("does not check the key on the web side when crawls run on GitHub Actions", () => {
    expect(sourceEnvStatus(["REED_API_KEY"], {}, "github")).toEqual({
      missing: [],
      remote: true,
    });
  });

  it("shows nothing for sources that need no key", () => {
    expect(sourceEnvStatus([], {}, "github")).toEqual({ missing: [], remote: false });
  });

  it("shows Apify as set in GitHub Actions instead of checking the web environment", () => {
    expect(sourceEnvStatus(["APIFY_TOKEN", "APIFY_ACTOR_ID"], {}, "github")).toEqual({
      missing: [],
      remote: true,
    });
  });

  it("still checks Apify on the web side with the queue runner", () => {
    expect(sourceEnvStatus(["APIFY_TOKEN"], {}, "queue")).toEqual({
      missing: ["APIFY_TOKEN"],
      remote: false,
    });
  });
});

describe("apifyConfigured", () => {
  const actorId = APIFY_PROFILES[0]!.actorIds[0]!;

  it("is true in github mode even though the web app has no Apify variables", () => {
    expect(apifyConfigured({}, "github")).toBe(true);
  });

  it("checks the token, actor id and profile in queue mode", () => {
    expect(apifyConfigured({}, "queue")).toBe(false);
    expect(apifyConfigured({ APIFY_TOKEN: "t" }, "queue")).toBe(false);
    expect(apifyConfigured({ APIFY_TOKEN: "t", APIFY_ACTOR_ID: "someone/else" }, "queue")).toBe(
      false,
    );
    expect(apifyConfigured({ APIFY_TOKEN: "t", APIFY_ACTOR_ID: actorId }, "queue")).toBe(true);
  });
});
