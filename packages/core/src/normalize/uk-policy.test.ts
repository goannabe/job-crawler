import { describe, expect, it } from "@jest/globals";
import { classifyUk, isUkJob, isUkSearchLocation } from "./uk-policy";

const verdict = (locationRaw: string | null, extra: Parameters<typeof classifyUk>[0] = {}) =>
  classifyUk({ locationRaw, ...extra });

describe("classifyUk: UK signals", () => {
  it.each([
    "London, UK",
    "Remote (UK)",
    "Remote - UK",
    "United Kingdom",
    "Remote - Great Britain",
    "London (GB)",
    "England",
    "Scotland",
    "Wales",
    "Northern Ireland",
    "Hybrid, Manchester",
  ])("accepts the UK marker or place in %j", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it.each([
    "Edinburgh",
    "Glasgow",
    "Aberdeen",
    "Dundee",
    "Inverness",
    "Stirling",
    "Perth",
    "Livingston",
    "Paisley",
    "Cardiff",
    "Swansea",
    "Newport",
    "Belfast",
    "Derry",
    "Londonderry",
    "Derry/Londonderry",
  ])("recognises Scottish, Welsh and Northern Irish place %j", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it.each([
    "Bedford",
    "Telford",
    "Tamworth",
    "Epsom",
    "Enfield",
    "Fareham",
    "Halesowen",
    "Chesterfield",
    "Burgess Hill",
    "Oxfordshire",
    "Avonmouth",
    "Devon",
    "Surrey",
    "West Yorkshire",
  ])("recognises the UK town or county %j that Reed returns", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it.each(["GU98AD", "EC2N1HN", "EH1 1YZ", "BT1 5GS", "SW1A 2AA", "M1 1AE", "Didcot OX11 0QX"])(
    "accepts the UK postcode in %j with or without a space",
    (loc) => {
      expect(verdict(loc)).toBe("uk");
    },
  );

  it("accepts a source country of GB or a UK country name even with a non-UK looking location", () => {
    expect(verdict("Somewhere", { countryCode: "GB" })).toBe("uk");
    expect(verdict("Stockholm", { countryCode: "GB" })).toBe("uk");
    expect(verdict(null, { countryCode: "United Kingdom" })).toBe("uk");
    expect(verdict(null, { countryCode: "gb" })).toBe("uk");
  });

  it("lets an explicit UK signal win over a non-UK one", () => {
    expect(verdict("UK / Europe")).toBe("uk");
    expect(verdict("London or Dublin, UK")).toBe("uk");
    expect(verdict("Remote - UK or Worldwide")).toBe("uk");
  });

  it("reads location hints", () => {
    expect(classifyUk({ locationRaw: null, locationHints: ["London Office"] })).toBe("uk");
    expect(classifyUk({ locationRaw: null, locationHints: ["Riga Office"] })).toBe("non_uk");
  });
});

describe("classifyUk: non-UK signals", () => {
  it.each([
    "Zurich",
    "Zürich",
    "Neuchatel",
    "Geneva",
    "Dublin",
    "Paris",
    "Berlin",
    "Amsterdam",
    "Stockholm",
    "Madrid",
    "Lisbon",
    "Warsaw",
    "New York",
    "San Francisco",
    "Toronto",
    "Singapore",
    "Bangalore",
  ])("rejects the major non-UK city %j", (loc) => {
    expect(verdict(loc)).toBe("non_uk");
  });

  it.each([
    "Germany",
    "Dublin, Ireland",
    "Republic of Ireland",
    "United States",
    "Remote - USA",
    "Canada",
    "Australia",
    "München (DE)",
    "Dublin, IE",
    "Paris (FR)",
  ])("rejects non-UK country names and codes in %j", (loc) => {
    expect(verdict(loc)).toBe("non_uk");
  });

  it.each([
    "Remote - Europe",
    "EMEA",
    "EU",
    "Worldwide",
    "Global",
    "Remote, North America",
    "APAC",
  ])("rejects the region word in %j when there is no UK signal", (loc) => {
    expect(verdict(loc)).toBe("non_uk");
  });

  it.each([
    "Cambridge, MA",
    "Birmingham, Alabama",
    "Birmingham, AL",
    "London, Ontario",
    "London, ON",
    "Reading, PA",
    "Manchester, NH",
  ])("rejects a UK-named place in another country: %j", (loc) => {
    expect(verdict(loc)).toBe("non_uk");
  });

  it("does not mistake New South Wales or New England for the UK", () => {
    expect(verdict("Sydney, New South Wales")).toBe("non_uk");
    expect(verdict("Boston, New England, USA")).toBe("non_uk");
  });

  it("treats Perth as Scottish unless Australia or WA appears", () => {
    expect(verdict("Perth")).toBe("uk");
    expect(verdict("Perth, Scotland")).toBe("uk");
    expect(verdict("Perth, Australia")).toBe("non_uk");
    expect(verdict("Perth, Western Australia")).toBe("non_uk");
    expect(verdict("Perth, WA")).toBe("non_uk");
  });

  it("rejects a non-GB source country when there is no UK marker", () => {
    expect(verdict("Remote", { countryCode: "DE" })).toBe("non_uk");
    expect(verdict(null, { countryCode: "United States" })).toBe("non_uk");
  });
});

describe("classifyUk: UK places that contain a foreign place name", () => {
  it.each([
    "Virginia Water",
    "Virginia Water, Surrey",
    "Canada Water",
    "Canada Water, London",
    "Holland Park",
    "Holland Park, London",
    "Holland-on-Sea",
    "Holland on Sea, Essex",
    "Melbourne, Derbyshire",
    "Melbourne (Derbyshire)",
    "New Holland, Lincolnshire",
    "Washington, Tyne and Wear",
    "Boston, Lincolnshire",
  ])("accepts %j", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it("still rejects the foreign namesakes", () => {
    expect(verdict("Melbourne")).toBe("non_uk");
    expect(verdict("Melbourne, Australia")).toBe("non_uk");
    expect(verdict("Virginia, USA")).toBe("non_uk");
    expect(verdict("Canada")).toBe("non_uk");
    expect(verdict("Holland")).toBe("non_uk");
  });
});

describe("classifyUk: a known UK place beats weak foreign words", () => {
  it.each([
    "London, Berlin",
    "London or Remote (Europe)",
    "London / Dublin",
    "Manchester, Remote - EMEA",
    "London; Worldwide",
  ])("accepts %j", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it("accepts a multi-location Lever posting with no country", () => {
    expect(
      classifyUk({
        locationRaw: "London",
        locationHints: ["London", "New York"],
      }),
    ).toBe("uk");
  });

  it("still rejects foreign-only multi-location postings", () => {
    expect(classifyUk({ locationRaw: "New York", locationHints: ["Berlin"] })).toBe("non_uk");
    expect(verdict("New York")).toBe("non_uk");
  });

  it.each(["Cambridge, MA", "Perth, WA", "Perth, Australia", "London, Ontario", "London, Canada"])(
    "keeps the strong non-UK case %j rejected",
    (loc) => {
      expect(verdict(loc)).toBe("non_uk");
    },
  );
});

describe("classifyUk: outward-only postcodes are not US states", () => {
  it.each([
    "Canterbury, CT1",
    "Derby, DE1",
    "Maidstone, ME14",
    "Warrington, WA1",
    "Tonbridge, TN9",
    "Carlisle, CA1",
    "St Albans, AL1",
    "Aberdeen, AB10",
    "Newcastle, NE1",
  ])("accepts %j", (loc) => {
    expect(verdict(loc)).toBe("uk");
  });

  it("still rejects a real state code with or without a zip", () => {
    expect(verdict("Seattle, WA")).toBe("non_uk");
    expect(verdict("Seattle, WA 98101")).toBe("non_uk");
    expect(verdict("Austin, TX")).toBe("non_uk");
  });
});

describe("classifyUk: false UK markers and case", () => {
  it("does not treat New Britain or New England as the UK", () => {
    expect(verdict("New Britain, CT")).toBe("non_uk");
    expect(verdict("New England")).toBe("non_uk");
    expect(verdict("Sydney, New South Wales")).toBe("non_uk");
  });

  it("matches postcodes in any case", () => {
    expect(verdict("london sw1a 1aa")).toBe("uk");
    expect(verdict("gu98ad")).toBe("uk");
    expect(verdict("ec2n 1hn")).toBe("uk");
  });
});

describe("classifyUk: unknown", () => {
  it.each([null, undefined, "", "   ", "Remote", "Hybrid working", "Somewhere nice", "Smalltown"])(
    "returns unknown for %j",
    (loc) => {
      expect(verdict(loc as string | null)).toBe("unknown");
    },
  );
});

describe("isUkJob", () => {
  it("keeps unknown locations only for UK job boards", () => {
    expect(isUkJob({ locationRaw: "Smalltown" }, true)).toBe(true);
    expect(isUkJob({ locationRaw: "Smalltown" }, false)).toBe(false);
    expect(isUkJob({ locationRaw: null }, true)).toBe(true);
    expect(isUkJob({ locationRaw: "Remote" }, false)).toBe(false);
  });

  it("rejects clear non-UK locations even on a UK board", () => {
    expect(isUkJob({ locationRaw: "Neuchatel" }, true)).toBe(false);
    expect(isUkJob({ locationRaw: "Zurich" }, true)).toBe(false);
  });

  it("accepts UK locations on any board", () => {
    expect(isUkJob({ locationRaw: "Epsom" }, false)).toBe(true);
    expect(isUkJob({ locationRaw: "Edinburgh" }, false)).toBe(true);
  });
});

describe("isUkSearchLocation", () => {
  it("accepts UK and unknown values and rejects clearly non-UK ones", () => {
    expect(isUkSearchLocation("London")).toBe(true);
    expect(isUkSearchLocation("Perth")).toBe(true);
    expect(isUkSearchLocation("Smalltown")).toBe(true);
    expect(isUkSearchLocation("Zurich")).toBe(false);
    expect(isUkSearchLocation("Germany")).toBe(false);
    expect(isUkSearchLocation("Remote - Europe")).toBe(false);
  });
});
