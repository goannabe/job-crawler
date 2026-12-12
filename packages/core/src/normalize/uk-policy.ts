import { APP_CONFIG } from "../config";
import { parseLocation } from "./location";

export type UkVerdict = "uk" | "non_uk" | "unknown";

export interface UkSignals {
  locationRaw?: string | null;
  locationHints?: string[];
  countryCode?: string | null;
}

const UK_COUNTRY_VALUES = new Set([
  APP_CONFIG.crawl.country.toLowerCase(),
  "uk",
  "united kingdom",
  "great britain",
  "england",
  "scotland",
  "wales",
  "northern ireland",
]);

const UK_MARKER_RE =
  /\b(uk|u\.k\.|united kingdom|great britain|britain|gb|england|scotland|wales|northern ireland)\b/i;
const FALSE_UK_MARKER_RE = /\b(new south wales|new england|new britain)\b/gi;
const FOREIGN_PLACE_RE = /\bnew york\b/gi;
const UK_COLLISION_RE = new RegExp(
  [
    "canada water",
    "virginia water",
    "holland park",
    "holland on sea",
    "new holland",
    "melbourne[ ,()]+derbyshire",
    "washington[ ,()]+(?:tyne and wear|tyne & wear|sunderland)",
    "boston[ ,()]+lincolnshire",
  ]
    .map((p) => `\\b${p}\\b`)
    .join("|"),
  "gi",
);
const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/;

const UK_EXTRA_PLACES = [
  "bedford",
  "telford",
  "tamworth",
  "epsom",
  "enfield",
  "fareham",
  "halesowen",
  "chesterfield",
  "burgess hill",
  "avonmouth",
  "perth",
  "livingston",
  "paisley",
  "londonderry",
  "lisburn",
  "newry",
  "armagh",
  "bangor",
  "wrexham",
  "merthyr tydfil",
  "bridgend",
  "llandudno",
  "kilmarnock",
  "ayr",
  "falkirk",
  "dunfermline",
  "kirkcaldy",
  "cumbernauld",
  "east kilbride",
  "motherwell",
  "airdrie",
  "greenock",
  "elgin",
  "stevenage",
  "harlow",
  "basildon",
  "romford",
  "bromley",
  "kingston upon thames",
  "richmond upon thames",
  "sutton",
  "uxbridge",
  "hounslow",
  "wembley",
  "stratford upon avon",
  "leamington spa",
  "solihull",
  "dudley",
  "walsall",
  "redditch",
  "kidderminster",
  "shrewsbury",
  "hereford",
  "stafford",
  "lichfield",
  "burton upon trent",
  "loughborough",
  "kettering",
  "wellingborough",
  "grantham",
  "scunthorpe",
  "grimsby",
  "rotherham",
  "barnsley",
  "halifax",
  "keighley",
  "scarborough",
  "bolton",
  "oldham",
  "rochdale",
  "bury",
  "wigan",
  "st helens",
  "southport",
  "birkenhead",
  "crewe",
  "macclesfield",
  "lancaster",
  "burnley",
  "blackburn",
  "barrow in furness",
  "gateshead",
  "hartlepool",
  "stockton on tees",
  "bournemouth",
  "weymouth",
  "salisbury",
  "winchester",
  "eastbourne",
  "hastings",
  "worthing",
  "chichester",
  "horsham",
  "redhill",
  "reigate",
  "dartford",
  "tonbridge",
  "tunbridge wells",
  "gillingham",
  "chatham",
  "ashford",
  "folkestone",
  "dover",
  "margate",
  "newbury",
  "bracknell",
  "maidenhead",
  "high wycombe",
  "aylesbury",
  "banbury",
  "swindon",
  "taunton",
  "yeovil",
  "truro",
  "penzance",
  "falmouth",
  "newquay",
  "torquay",
  "barnstaple",
  "bideford",
  "cheltenham",
  "stroud",
  "kings lynn",
  "great yarmouth",
  "lowestoft",
  "bury st edmunds",
  "stevenage",
  "hemel hempstead",
  "harpenden",
  "welwyn garden city",
  "hatfield",
  "bishops stortford",
  "brentwood",
  "billericay",
  "braintree",
  "bletchley",
  "didcot",
  "abingdon",
  "witney",
  "bicester",
  "sandhurst",
  "farnborough",
  "aldershot",
  "camberley",
  "farnham",
  "godalming",
  "leatherhead",
  "dorking",
  "cobham",
  "weybridge",
  "staines",
  "egham",
  "windsor",
  "eton",
];

const UK_COUNTIES = [
  "berkshire",
  "buckinghamshire",
  "cambridgeshire",
  "cheshire",
  "cornwall",
  "cumbria",
  "derbyshire",
  "devon",
  "dorset",
  "essex",
  "gloucestershire",
  "hampshire",
  "herefordshire",
  "hertfordshire",
  "kent",
  "lancashire",
  "leicestershire",
  "lincolnshire",
  "merseyside",
  "norfolk",
  "northamptonshire",
  "northumberland",
  "nottinghamshire",
  "oxfordshire",
  "rutland",
  "shropshire",
  "somerset",
  "staffordshire",
  "suffolk",
  "surrey",
  "sussex",
  "east sussex",
  "west sussex",
  "warwickshire",
  "wiltshire",
  "worcestershire",
  "west yorkshire",
  "south yorkshire",
  "north yorkshire",
  "east yorkshire",
  "tyne and wear",
  "county durham",
  "lanarkshire",
  "fife",
  "ayrshire",
  "aberdeenshire",
  "highlands",
  "argyll",
  "gwynedd",
  "powys",
  "pembrokeshire",
  "glamorgan",
  "county antrim",
  "county down",
  "isle of wight",
  "cotswolds",
  "west midlands",
  "greater manchester",
];

const NON_UK_COUNTRIES = [
  "usa",
  "alabama",
  "arizona",
  "california",
  "colorado",
  "florida",
  "illinois",
  "massachusetts",
  "michigan",
  "new jersey",
  "ohio",
  "oregon",
  "pennsylvania",
  "texas",
  "virginia",
  "ontario",
  "british columbia",
  "quebec",
  "u.s.a.",
  "united states",
  "america",
  "canada",
  "ireland",
  "germany",
  "deutschland",
  "france",
  "spain",
  "portugal",
  "netherlands",
  "holland",
  "poland",
  "india",
  "singapore",
  "australia",
  "new zealand",
  "brazil",
  "mexico",
  "switzerland",
  "schweiz",
  "sweden",
  "norway",
  "denmark",
  "finland",
  "italy",
  "austria",
  "belgium",
  "greece",
  "romania",
  "bulgaria",
  "czech republic",
  "czechia",
  "hungary",
  "israel",
  "uae",
  "united arab emirates",
  "turkey",
  "china",
  "japan",
  "south korea",
  "south africa",
  "nigeria",
  "kenya",
  "egypt",
  "argentina",
  "chile",
  "colombia",
  "philippines",
  "vietnam",
  "pakistan",
  "estonia",
  "latvia",
  "lithuania",
  "ukraine",
  "luxembourg",
  "cyprus",
  "malta",
  "croatia",
  "serbia",
  "slovakia",
  "slovenia",
  "iceland",
];

const NON_UK_REGIONS = [
  "europe",
  "european union",
  "emea",
  "eu",
  "apac",
  "americas",
  "north america",
  "latam",
  "worldwide",
  "global",
  "anywhere",
];

const NON_UK_CITIES = [
  "zurich",
  "zürich",
  "neuchatel",
  "neuchâtel",
  "geneva",
  "basel",
  "bern",
  "lausanne",
  "dublin",
  "cork",
  "galway",
  "paris",
  "berlin",
  "munich",
  "münchen",
  "hamburg",
  "frankfurt",
  "cologne",
  "amsterdam",
  "rotterdam",
  "stockholm",
  "gothenburg",
  "oslo",
  "copenhagen",
  "helsinki",
  "madrid",
  "barcelona",
  "lisbon",
  "porto",
  "warsaw",
  "krakow",
  "kraków",
  "prague",
  "vienna",
  "budapest",
  "rome",
  "milan",
  "brussels",
  "athens",
  "bucharest",
  "sofia",
  "riga",
  "tallinn",
  "vilnius",
  "kyiv",
  "istanbul",
  "dubai",
  "abu dhabi",
  "tel aviv",
  "cairo",
  "lagos",
  "nairobi",
  "cape town",
  "johannesburg",
  "new york",
  "san francisco",
  "los angeles",
  "seattle",
  "chicago",
  "austin",
  "atlanta",
  "miami",
  "toronto",
  "vancouver",
  "montreal",
  "ottawa",
  "sydney",
  "melbourne",
  "brisbane",
  "auckland",
  "hong kong",
  "tokyo",
  "seoul",
  "shanghai",
  "beijing",
  "bangalore",
  "bengaluru",
  "mumbai",
  "delhi",
  "hyderabad",
  "pune",
  "chennai",
  "sao paulo",
  "são paulo",
  "mexico city",
  "buenos aires",
];

const US_STATES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|ON|QC|BC|AB|NSW|VIC|QLD";

const NON_UK_ISO =
  "AU|AT|BE|BR|CA|CH|CL|CN|CO|CZ|DE|DK|EE|EG|ES|FI|FR|GR|HK|HU|IE|IL|IN|IT|JP|KE|KR|LT|LU|LV|MX|NG|NL|NO|NZ|PH|PK|PL|PT|RO|SE|SG|SI|SK|TR|UA|US|ZA";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordsRe(words: string[], flags = "i"): RegExp {
  const body = [...new Set(words)]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join("|");
  return new RegExp(`(?<![\\p{L}])(?:${body})(?![\\p{L}])`, `${flags}u`);
}

const STRONG_NON_UK_RE = wordsRe(NON_UK_COUNTRIES);
const WEAK_NON_UK_RE = wordsRe([...NON_UK_REGIONS, ...NON_UK_CITIES]);
const UK_EXTRA_RE = wordsRe([...UK_EXTRA_PLACES, ...UK_COUNTIES]);
const NON_UK_STATE_RE = new RegExp(`,\\s*(?:${US_STATES})(?=$|[\\s,;)])`);
const NON_UK_ISO_RE = new RegExp(`(?:[,(]\\s*)(?:${NON_UK_ISO})\\s*\\)?\\s*(?:$|[;,])`);

function normaliseText(s: string): string {
  return s.replace(/[-–—]/g, " ").replace(/\s+/g, " ").trim();
}

function textOf(signals: UkSignals): string {
  return normaliseText(
    [signals.locationRaw ?? "", ...(signals.locationHints ?? [])].filter(Boolean).join(" ; "),
  );
}

function countryVerdict(country: string | null | undefined): UkVerdict {
  const c = country?.trim();
  if (!c) return "unknown";
  if (UK_COUNTRY_VALUES.has(c.toLowerCase())) return "uk";
  return "non_uk";
}

export function classifyUk(signals: UkSignals): UkVerdict {
  const text = textOf(signals);
  const country = countryVerdict(signals.countryCode);

  if (country === "uk") return "uk";
  const withoutFalseMarkers = text.replace(FALSE_UK_MARKER_RE, " ");
  if (UK_MARKER_RE.test(withoutFalseMarkers)) return "uk";
  if (UK_POSTCODE_RE.test(text.toUpperCase())) return "uk";

  const collidesWithUkPlace = new RegExp(UK_COLLISION_RE.source, "i").test(text);
  const scan = text.replace(UK_COLLISION_RE, " ");

  if (country === "non_uk") return "non_uk";
  if (!text) return "unknown";
  const hasFalseUkPhrase = new RegExp(FALSE_UK_MARKER_RE.source, "i").test(text);
  if (
    hasFalseUkPhrase ||
    STRONG_NON_UK_RE.test(scan) ||
    NON_UK_STATE_RE.test(scan) ||
    NON_UK_ISO_RE.test(scan)
  )
    return "non_uk";

  const placeText = scan.replace(FALSE_UK_MARKER_RE, " ").replace(FOREIGN_PLACE_RE, " ");
  const parsed = parseLocation(placeText, [], { postcodeFallback: false });
  if (collidesWithUkPlace || parsed.city || parsed.region || UK_EXTRA_RE.test(placeText))
    return "uk";

  if (WEAK_NON_UK_RE.test(scan)) return "non_uk";
  return "unknown";
}

export function isUkJob(signals: UkSignals, ukBoard: boolean): boolean {
  const verdict = classifyUk(signals);
  if (verdict === "unknown") return ukBoard;
  return verdict === "uk";
}

export function isUkSearchLocation(value: string): boolean {
  return classifyUk({ locationRaw: value }) !== "non_uk";
}
