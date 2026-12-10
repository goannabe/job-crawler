import { describe, expect, it } from "@jest/globals";
import { summariseSources } from "./source-summary";

describe("summariseSources", () => {
  it("says 1 listing for a single posting", () => {
    expect(summariseSources([{ type: "lever", name: "lever-a", count: 1 }], 1)).toEqual({
      badges: [{ type: "lever", count: 1 }],
      more: 0,
      label: "1 listing",
    });
  });

  it("names the source when many listings come from one", () => {
    const view = summariseSources(
      [{ type: "reed", name: "Reed – software engineer", count: 54 }],
      54,
    );
    expect(view.label).toBe("54 listings on Reed");
    expect(view.badges).toEqual([{ type: "reed", count: 54 }]);
    expect(view.more).toBe(0);
  });

  it("merges sources of the same type into one badge", () => {
    const view = summariseSources(
      [
        { type: "greenhouse", name: "a", count: 1 },
        { type: "greenhouse", name: "b", count: 2 },
      ],
      3,
    );
    expect(view.badges).toEqual([{ type: "greenhouse", count: 3 }]);
    expect(view.label).toBe("3 listings on Greenhouse");
  });

  it("shows up to three badges then a +N", () => {
    const view = summariseSources(
      [
        { type: "reed", name: "r", count: 2 },
        { type: "greenhouse", name: "g", count: 1 },
        { type: "lever", name: "l", count: 1 },
        { type: "jsonld", name: "j", count: 1 },
      ],
      5,
    );
    expect(view.badges.map((b) => b.type)).toEqual(["reed", "greenhouse", "lever"]);
    expect(view.more).toBe(1);
    expect(view.label).toBe("5 listings");
  });

  it("copes with no sources", () => {
    expect(summariseSources([], 0)).toEqual({ badges: [], more: 0, label: "0 listings" });
  });
});
