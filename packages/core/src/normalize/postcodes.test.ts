import { describe, expect, it } from "@jest/globals";
import { parseLocation } from "./location";
import {
  CROWN_DEPENDENCY_AREAS,
  placeForPostcodeArea,
  POSTCODE_AREAS,
  postcodeAreaLetters,
} from "./postcodes";
import { classifyUk } from "./uk-policy";
import { buildDedupeKey } from "./index";

const REGION_NAMES = [
  "London",
  "South East",
  "South West",
  "East of England",
  "East Midlands",
  "West Midlands",
  "North West",
  "North East",
  "Yorkshire and the Humber",
  "Scotland",
  "Wales",
  "Northern Ireland",
];

describe("postcode area table", () => {
  it("covers every UK postcode area apart from the Crown Dependencies", () => {
    expect(Object.keys(POSTCODE_AREAS).length + CROWN_DEPENDENCY_AREAS.length).toBe(124);
  });

  it("uses one to two capital letters as keys and only known region names", () => {
    for (const [area, place] of Object.entries(POSTCODE_AREAS)) {
      expect(area).toMatch(/^[A-Z]{1,2}$/);
      expect(REGION_NAMES).toContain(place.region);
      expect(place.city.length).toBeGreaterThan(0);
    }
  });

  it("maps the London areas and Belfast", () => {
    for (const area of ["E", "EC", "N", "NW", "SE", "SW", "W", "WC"])
      expect(POSTCODE_AREAS[area]).toEqual({ city: "London", region: "London" });
    expect(POSTCODE_AREAS.BT).toEqual({ city: "Belfast", region: "Northern Ireland" });
    expect(POSTCODE_AREAS.GU).toEqual({ city: "Guildford", region: "South East" });
  });

  it("leaves Jersey, Guernsey and the Isle of Man unmapped", () => {
    for (const area of CROWN_DEPENDENCY_AREAS) expect(POSTCODE_AREAS[area]).toBeUndefined();
    expect(placeForPostcodeArea("JE2")).toBeNull();
    expect(placeForPostcodeArea("GY1")).toBeNull();
    expect(placeForPostcodeArea("IM1")).toBeNull();
  });

  it("uses the same display name and region as the place list for every city it recognises", () => {
    let recognised = 0;
    for (const place of Object.values(POSTCODE_AREAS)) {
      const parsed = parseLocation(place.city, [], { postcodeFallback: false });
      if (!parsed.city) continue;
      recognised++;
      expect(parsed.city).toBe(place.city);
      expect(parsed.region).toBe(place.region);
    }
    expect(recognised).toBeGreaterThan(30);
  });
});

describe("postcodeAreaLetters", () => {
  it("takes the leading letters of the outward code", () => {
    expect(postcodeAreaLetters("EC2N")).toBe("EC");
    expect(postcodeAreaLetters("m1")).toBe("M");
    expect(postcodeAreaLetters("GU9")).toBe("GU");
    expect(postcodeAreaLetters(null)).toBeNull();
    expect(postcodeAreaLetters("123")).toBeNull();
  });
});

describe("parseLocation with a postcode only", () => {
  it("fills city and region from the area, with and without the space", () => {
    expect(parseLocation("GU9 8AD")).toStrictEqual({
      city: "Guildford",
      region: "South East",
      postcodeArea: "GU9",
    });
    expect(parseLocation("GU98AD")).toStrictEqual({
      city: "Guildford",
      region: "South East",
      postcodeArea: "GU9",
    });
  });

  it("handles outward codes with a trailing letter", () => {
    expect(parseLocation("EC2N 1HN")).toStrictEqual({
      city: "London",
      region: "London",
      postcodeArea: "EC2N",
    });
    expect(parseLocation("ec2n1hn").city).toBe("London");
    expect(parseLocation("W1A 1AA").city).toBe("London");
  });

  it("finds the postcode inside a longer text or in a hint", () => {
    expect(parseLocation("Unit 4, Park Road, LS1 4AP").city).toBe("Leeds");
    expect(parseLocation(null, ["BT1 5GS"]).region).toBe("Northern Ireland");
  });

  it("keeps a place name ahead of the postcode", () => {
    expect(parseLocation("Manchester GU9 8AD")).toStrictEqual({
      city: "Manchester",
      region: "North West",
      postcodeArea: "GU9",
    });
  });

  it("does not map Crown Dependency postcodes to a UK region", () => {
    expect(parseLocation("JE2 3AB")).toStrictEqual({
      city: null,
      region: null,
      postcodeArea: "JE2",
    });
    expect(parseLocation("GY1 1AA").city).toBeNull();
    expect(parseLocation("IM1 1AA").region).toBeNull();
  });

  it("can switch the postcode fallback off", () => {
    expect(parseLocation("GU9 8AD", [], { postcodeFallback: false })).toStrictEqual({
      city: null,
      region: null,
      postcodeArea: "GU9",
    });
  });

  it("changes the dedupe place for a postcode-only job", () => {
    const base = {
      companyNormalized: "acme",
      titleNormalized: "engineer",
      remote: "onsite" as const,
    };
    const loc = parseLocation("GU9 8AD");
    expect(buildDedupeKey({ ...base, city: loc.city, region: loc.region })).toBe(
      "acme|engineer|guildford",
    );
  });
});

describe("UK policy is not affected by the postcode table", () => {
  it("still treats any UK-format postcode as UK, including Crown Dependencies", () => {
    expect(classifyUk({ locationRaw: "GU9 8AD" })).toBe("uk");
    expect(classifyUk({ locationRaw: "JE2 3AB" })).toBe("uk");
    expect(classifyUk({ locationRaw: "IM1 1AA" })).toBe("uk");
  });

  it("does not turn a foreign location into UK because of an area code", () => {
    expect(classifyUk({ locationRaw: "Berlin, Germany" })).toBe("non_uk");
    expect(classifyUk({ locationRaw: "Austin, TX" })).toBe("non_uk");
    expect(classifyUk({ locationRaw: "Remote" })).toBe("unknown");
  });
});
