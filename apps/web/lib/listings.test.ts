import { describe, expect, it } from "@jest/globals";
import { groupListings, locationLabel, type ListingRow } from "./listings";

const row = (over: Partial<ListingRow>): ListingRow => ({
  id: 1,
  url: "https://x.example/1",
  sourceName: "Reed",
  sourceType: "reed",
  locationRaw: null,
  city: null,
  region: null,
  postedAt: null,
  ...over,
});

describe("locationLabel", () => {
  it("prefers the raw text, then city and region, then a placeholder", () => {
    expect(locationLabel(row({ locationRaw: " Didcot ", city: "Oxford" }))).toBe("Didcot");
    expect(locationLabel(row({ city: "Leeds", region: "Yorkshire and the Humber" }))).toBe(
      "Leeds, Yorkshire and the Humber",
    );
    expect(locationLabel(row({ city: "London", region: "London" }))).toBe("London");
    expect(locationLabel(row({}))).toBe("Location not given");
  });
});

describe("groupListings", () => {
  it("groups by source name, keeps row order and sorts groups", () => {
    const groups = groupListings([
      row({ id: 1, sourceName: "Reed" }),
      row({ id: 2, sourceName: "Greenhouse", sourceType: "greenhouse" }),
      row({ id: 3, sourceName: "Reed" }),
    ]);
    expect(groups.map((g) => g.sourceName)).toEqual(["Greenhouse", "Reed"]);
    expect(groups[1]!.rows.map((r) => r.id)).toEqual([1, 3]);
  });

  it("does not cut long lists off", () => {
    const many = Array.from({ length: 54 }, (_, i) => row({ id: i + 1 }));
    expect(groupListings(many)[0]!.rows).toHaveLength(54);
  });
});

describe("groupListings hidden flag", () => {
  it("marks a group hidden only when its listings come from a hidden source", () => {
    const groups = groupListings([
      row({ id: 1, sourceName: "Reed" }),
      row({ id: 2, sourceName: "Apify", sourceType: "apify", hidden: true }),
    ]);
    expect(groups.map((g) => [g.sourceName, g.hidden])).toEqual([
      ["Apify", true],
      ["Reed", false],
    ]);
  });
});
