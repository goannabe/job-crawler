export interface PostcodePlace {
  city: string;
  region: string;
}

const L = "London";
const SE = "South East";
const SW = "South West";
const EE = "East of England";
const EM = "East Midlands";
const WM = "West Midlands";
const NW = "North West";
const NE = "North East";
const YH = "Yorkshire and the Humber";
const SC = "Scotland";
const WA = "Wales";
const NI = "Northern Ireland";

export const POSTCODE_AREAS: Readonly<Record<string, PostcodePlace>> = {
  AB: { city: "Aberdeen", region: SC },
  AL: { city: "St Albans", region: EE },
  B: { city: "Birmingham", region: WM },
  BA: { city: "Bath", region: SW },
  BB: { city: "Blackburn", region: NW },
  BD: { city: "Bradford", region: YH },
  BH: { city: "Bournemouth", region: SW },
  BL: { city: "Bolton", region: NW },
  BN: { city: "Brighton", region: SE },
  BR: { city: "Bromley", region: L },
  BS: { city: "Bristol", region: SW },
  BT: { city: "Belfast", region: NI },
  CA: { city: "Carlisle", region: NW },
  CB: { city: "Cambridge", region: EE },
  CF: { city: "Cardiff", region: WA },
  CH: { city: "Chester", region: NW },
  CM: { city: "Chelmsford", region: EE },
  CO: { city: "Colchester", region: EE },
  CR: { city: "Croydon", region: L },
  CT: { city: "Canterbury", region: SE },
  CV: { city: "Coventry", region: WM },
  CW: { city: "Crewe", region: NW },
  DA: { city: "Dartford", region: SE },
  DD: { city: "Dundee", region: SC },
  DE: { city: "Derby", region: EM },
  DG: { city: "Dumfries", region: SC },
  DH: { city: "Durham", region: NE },
  DL: { city: "Darlington", region: NE },
  DN: { city: "Doncaster", region: YH },
  DT: { city: "Dorchester", region: SW },
  DY: { city: "Dudley", region: WM },
  E: { city: "London", region: L },
  EC: { city: "London", region: L },
  EH: { city: "Edinburgh", region: SC },
  EN: { city: "Enfield", region: L },
  EX: { city: "Exeter", region: SW },
  FK: { city: "Falkirk", region: SC },
  FY: { city: "Blackpool", region: NW },
  G: { city: "Glasgow", region: SC },
  GL: { city: "Gloucester", region: SW },
  GU: { city: "Guildford", region: SE },
  HA: { city: "Harrow", region: L },
  HD: { city: "Huddersfield", region: YH },
  HG: { city: "Harrogate", region: YH },
  HP: { city: "Hemel Hempstead", region: EE },
  HR: { city: "Hereford", region: WM },
  HS: { city: "Stornoway", region: SC },
  HU: { city: "Hull", region: YH },
  HX: { city: "Halifax", region: YH },
  IG: { city: "Ilford", region: L },
  IP: { city: "Ipswich", region: EE },
  IV: { city: "Inverness", region: SC },
  KA: { city: "Kilmarnock", region: SC },
  KT: { city: "Kingston upon Thames", region: L },
  KW: { city: "Kirkwall", region: SC },
  KY: { city: "Kirkcaldy", region: SC },
  L: { city: "Liverpool", region: NW },
  LA: { city: "Lancaster", region: NW },
  LD: { city: "Llandrindod Wells", region: WA },
  LE: { city: "Leicester", region: EM },
  LL: { city: "Llandudno", region: WA },
  LN: { city: "Lincoln", region: EM },
  LS: { city: "Leeds", region: YH },
  LU: { city: "Luton", region: EE },
  M: { city: "Manchester", region: NW },
  ME: { city: "Rochester", region: SE },
  MK: { city: "Milton Keynes", region: SE },
  ML: { city: "Motherwell", region: SC },
  N: { city: "London", region: L },
  NE: { city: "Newcastle", region: NE },
  NG: { city: "Nottingham", region: EM },
  NN: { city: "Northampton", region: EM },
  NP: { city: "Newport", region: WA },
  NR: { city: "Norwich", region: EE },
  NW: { city: "London", region: L },
  OL: { city: "Oldham", region: NW },
  OX: { city: "Oxford", region: SE },
  PA: { city: "Paisley", region: SC },
  PE: { city: "Peterborough", region: EE },
  PH: { city: "Perth", region: SC },
  PL: { city: "Plymouth", region: SW },
  PO: { city: "Portsmouth", region: SE },
  PR: { city: "Preston", region: NW },
  RG: { city: "Reading", region: SE },
  RH: { city: "Redhill", region: SE },
  RM: { city: "Romford", region: L },
  S: { city: "Sheffield", region: YH },
  SA: { city: "Swansea", region: WA },
  SE: { city: "London", region: L },
  SG: { city: "Stevenage", region: EE },
  SK: { city: "Stockport", region: NW },
  SL: { city: "Slough", region: SE },
  SM: { city: "Sutton", region: L },
  SN: { city: "Swindon", region: SW },
  SO: { city: "Southampton", region: SE },
  SP: { city: "Salisbury", region: SW },
  SR: { city: "Sunderland", region: NE },
  SS: { city: "Southend-on-Sea", region: EE },
  ST: { city: "Stoke-on-Trent", region: WM },
  SW: { city: "London", region: L },
  SY: { city: "Shrewsbury", region: WM },
  TA: { city: "Taunton", region: SW },
  TD: { city: "Galashiels", region: SC },
  TF: { city: "Telford", region: WM },
  TN: { city: "Tunbridge Wells", region: SE },
  TQ: { city: "Torquay", region: SW },
  TR: { city: "Truro", region: SW },
  TS: { city: "Middlesbrough", region: NE },
  TW: { city: "Twickenham", region: L },
  UB: { city: "Southall", region: L },
  W: { city: "London", region: L },
  WA: { city: "Warrington", region: NW },
  WC: { city: "London", region: L },
  WD: { city: "Watford", region: EE },
  WF: { city: "Wakefield", region: YH },
  WN: { city: "Wigan", region: NW },
  WR: { city: "Worcester", region: WM },
  WS: { city: "Walsall", region: WM },
  WV: { city: "Wolverhampton", region: WM },
  YO: { city: "York", region: YH },
  ZE: { city: "Lerwick", region: SC },
};

export const CROWN_DEPENDENCY_AREAS: readonly string[] = ["GY", "IM", "JE"];

export function postcodeAreaLetters(outward: string | null | undefined): string | null {
  const m = outward?.toUpperCase().match(/^[A-Z]{1,2}/);
  return m ? m[0] : null;
}

export function placeForPostcodeArea(outward: string | null | undefined): PostcodePlace | null {
  const area = postcodeAreaLetters(outward);
  return area ? (POSTCODE_AREAS[area] ?? null) : null;
}
