/** UK towns/cities we recognise, mapped to their ITL1 region. Extend freely. */
const PLACES: Record<string, string> = {
  london: "London",
  croydon: "London",
  "canary wharf": "London",
  manchester: "North West",
  salford: "North West",
  liverpool: "North West",
  stockport: "North West",
  bolton: "North West",
  warrington: "North West",
  preston: "North West",
  blackpool: "North West",
  chester: "North West",
  carlisle: "North West",
  birmingham: "West Midlands",
  coventry: "West Midlands",
  wolverhampton: "West Midlands",
  worcester: "West Midlands",
  "stoke on trent": "West Midlands",
  leeds: "Yorkshire and the Humber",
  sheffield: "Yorkshire and the Humber",
  bradford: "Yorkshire and the Humber",
  york: "Yorkshire and the Humber",
  hull: "Yorkshire and the Humber",
  huddersfield: "Yorkshire and the Humber",
  wakefield: "Yorkshire and the Humber",
  doncaster: "Yorkshire and the Humber",
  harrogate: "Yorkshire and the Humber",
  newcastle: "North East",
  "newcastle upon tyne": "North East",
  sunderland: "North East",
  middlesbrough: "North East",
  durham: "North East",
  darlington: "North East",
  nottingham: "East Midlands",
  leicester: "East Midlands",
  derby: "East Midlands",
  lincoln: "East Midlands",
  northampton: "East Midlands",
  hinckley: "East Midlands",
  cambridge: "East of England",
  norwich: "East of England",
  ipswich: "East of England",
  peterborough: "East of England",
  luton: "East of England",
  colchester: "East of England",
  chelmsford: "East of England",
  southend: "East of England",
  watford: "East of England",
  "st albans": "East of England",
  oxford: "South East",
  reading: "South East",
  brighton: "South East",
  southampton: "South East",
  portsmouth: "South East",
  "milton keynes": "South East",
  guildford: "South East",
  woking: "South East",
  slough: "South East",
  crawley: "South East",
  maidstone: "South East",
  canterbury: "South East",
  basingstoke: "South East",
  bristol: "South West",
  bath: "South West",
  exeter: "South West",
  plymouth: "South West",
  swindon: "South West",
  gloucester: "South West",
  cheltenham: "South West",
  bournemouth: "South West",
  poole: "South West",
  dorchester: "South West",
  edinburgh: "Scotland",
  glasgow: "Scotland",
  aberdeen: "Scotland",
  dundee: "Scotland",
  inverness: "Scotland",
  stirling: "Scotland",
  cardiff: "Wales",
  swansea: "Wales",
  newport: "Wales",
  belfast: "Northern Ireland",
  derry: "Northern Ireland",
};

const REGIONS: Record<string, string> = {
  "greater london": "London",
  "central london": "London",
  "city of london": "London",
  "south east": "South East",
  "south west": "South West",
  "north west": "North West",
  "north east": "North East",
  "west midlands": "West Midlands",
  "east midlands": "East Midlands",
  midlands: "Midlands",
  yorkshire: "Yorkshire and the Humber",
  "east anglia": "East of England",
  "east of england": "East of England",
  scotland: "Scotland",
  wales: "Wales",
  "northern ireland": "Northern Ireland",
};

const CITY_DISPLAY: Record<string, string> = {
  "newcastle upon tyne": "Newcastle",
  "stoke on trent": "Stoke-on-Trent",
  "st albans": "St Albans",
};

const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Longest names first so "newcastle upon tyne" beats "newcastle".
const PLACE_RE = new RegExp(
  `\\b(${Object.keys(PLACES)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join("|")})\\b`,
);
const REGION_RE = new RegExp(
  `\\b(${Object.keys(REGIONS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join("|")})\\b`,
);
const POSTCODE_RE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/;
const UK_MARKER_RE =
  /\b(uk|u\.k\.|united kingdom|great britain|gb|england|scotland|wales|northern ireland|britain)\b/i;
const NON_UK_COUNTRY_RE =
  /\b(usa|united states|canada|ireland|germany|france|spain|portugal|netherlands|poland|india|singapore|australia|brazil|mexico|emea|apac|americas)\b/i;
// "(DE)" country codes (Lever style) and ", NY" US state suffixes — case-sensitive on purpose.
const NON_UK_CODE_RE =
  /\((?!GB\)|UK\))[A-Z]{2}\)|,\s*(AL|AK|AZ|CA|CO|CT|FL|GA|IL|MA|MD|MI|MN|NC|NJ|NY|OH|OR|PA|TX|VA|WA)\b/;

function normaliseForMatch(s: string): string {
  return s.toLowerCase().replace(/[-–]/g, " ").replace(/\s+/g, " ");
}

export interface ParsedLocation {
  city: string | null;
  region: string | null;
  postcodeArea: string | null;
}

export function parseLocation(
  raw: string | null | undefined,
  hints: string[] = [],
): ParsedLocation {
  const text = [raw ?? "", ...hints].filter(Boolean).join(", ");
  const lower = normaliseForMatch(text);
  const placeMatch = lower.match(PLACE_RE)?.[1];
  const regionMatch = lower.match(REGION_RE)?.[1];
  const postcode = text.toUpperCase().match(POSTCODE_RE)?.[1] ?? null;

  const city = placeMatch ? (CITY_DISPLAY[placeMatch] ?? titleCase(placeMatch)) : null;
  const region = placeMatch ? PLACES[placeMatch]! : regionMatch ? REGIONS[regionMatch]! : null;
  return { city, region, postcodeArea: postcode };
}

/**
 * Is this location string in the UK? Used to filter ATS boards of international
 * companies (e.g. Monzo lists Barcelona and Dublin roles too).
 */
export function isUkLocation(raw: string | null | undefined, hints: string[] = []): boolean {
  const text = [raw ?? "", ...hints].filter(Boolean).join(" ; ");
  if (!text.trim()) return false;
  if (UK_MARKER_RE.test(text)) return true;
  if (NON_UK_COUNTRY_RE.test(text) || NON_UK_CODE_RE.test(text)) return false;
  const lower = normaliseForMatch(text);
  return PLACE_RE.test(lower) || REGION_RE.test(lower) || POSTCODE_RE.test(text.toUpperCase());
}
