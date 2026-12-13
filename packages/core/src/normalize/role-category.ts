import { ROLE_CATEGORIES, type RoleCategory, type SourceType } from "../types";
import { normalizeTitle } from "./fields";

export { ROLE_CATEGORIES };
export type { RoleCategory };

export interface RoleRule {
  id: string;
  pattern: RegExp;
}

export interface RoleContext {
  sourceType?: SourceType;
}

const MAX_TITLE_LENGTH = 300;

export const COMPANY_BOARD_SOURCES: readonly SourceType[] = ["greenhouse", "lever"];

export interface RoleClassification {
  category: RoleCategory;
  rule: string | null;
}

const alt = (words: string[]) => `(?:${words.join("|")})`;
const gap = (n: number) => `(?:\\w+\\s+){0,${n}}`;
const rx = (source: string) => new RegExp(source);

const NOUNS = alt([
  "engineers?",
  "engineering",
  "developers?",
  "programmers?",
  "architects?",
  "testers?",
]);

const SOFTWARE_NOUNS = alt([NOUNS, "development"]);

const TECH_TERMS = alt([
  "backend",
  "frontend",
  "fullstack",
  "web",
  "ios",
  "android",
  "cloud",
  "devops",
  "devsecops",
  "sre",
  "site reliability",
  "server side",
  "machine learning",
  "ai",
  "genai",
  "generative ai",
  "llm",
  "deep learning",
  "computer vision",
  "nlp",
  "mlops",
  "embedded",
  "firmware",
  "qa",
  "sdet",
  "test automation",
  "quality assurance",
  "application security",
  "appsec",
  "security",
  "cyber security",
  "cybersecurity",
  "information security",
  "infosec",
  "network automation",
  "network software",
  "release",
  "build",
  "game",
  "games",
  "blockchain",
  "api",
  "database",
  "etl",
  "graphics",
  "compiler",
  "kernel",
  "platform",
  "infrastructure",
  "java",
  "javascript",
  "typescript",
  "python",
  "golang",
  "rust",
  "ruby",
  "php",
  "scala",
  "kotlin",
  "swift",
  "c#",
  "c\\+\\+",
  "net",
  "dotnet",
  "react",
  "angular",
  "vue",
  "node",
  "nodejs",
  "sql",
  "salesforce",
  "sharepoint",
  "wordpress",
  "shopify",
  "magento",
  "drupal",
  "unity",
  "unreal",
]);

const NON_SOFTWARE_DEVELOPER_WORDS = alt([
  "property",
  "land",
  "business",
  "learning",
  "elearning",
  "instructional",
  "content",
  "course",
  "curriculum",
  "training",
  "brand",
  "recipe",
  "menu",
  "flavou?r",
  "fragrance",
  "formulation",
  "packaging",
  "garment",
  "textile",
  "fashion",
  "food",
  "fund",
  "fundraising",
  "grant",
  "membership",
  "housing",
  "homes?",
  "residential",
  "commercial",
  "estates?",
  "site",
  "planning",
  "hotel",
  "hospitality",
  "restaurant",
  "franchise",
  "account",
  "territory",
  "area",
  "regional",
  "partner",
  "partnership",
  "store",
  "retail",
  "dealer",
  "channel",
  "client",
  "customer",
  "supplier",
  "vendor",
  "charity",
  "community",
  "workforce",
  "skills",
  "people",
  "talent",
  "career",
  "careers",
  "student",
  "leadership",
  "organisational",
  "organizational",
  "wellbeing",
  "sales",
  "market",
  "marketing",
  "product",
  "project",
  "portfolio",
  "strategic",
  "mortgage",
  "new",
  "solar",
  "wind",
  "farm",
  "energy",
  "renewables?",
  "battery",
  "storage",
  "executive",
  "manager",
  "director",
  "relations",
]);

const DEVELOPER = "\\bdevelopers?\\b";

const TECH_SIGNAL = alt([
  "software",
  "programmers?",
  "firmware",
  "web",
  "game",
  "games",
  "unity",
  "unreal",
  "java",
  "javascript",
  "typescript",
  "python",
  "golang",
  "php",
  "kotlin",
  "react",
  "angular",
  "vue",
  "nodejs",
  "node",
  "salesforce",
  "sql",
  "api",
  "database",
  "backend",
  "frontend",
  "fullstack",
  "cloud",
  "devops",
  "machine learning",
  "ai",
  "ios",
  "android",
  "mobile",
  "embedded",
  "platform",
  "data",
  "security",
  "c#",
  "c\\+\\+",
  "dotnet",
]);

const NEAR = (terms: string, nouns: string, words: number) =>
  `\\b${terms}\\s+${gap(words)}${nouns}\\b`;

const TECH_WORDS = alt([
  "software",
  "technology",
  "platform",
  "data",
  "cloud",
  "backend",
  "frontend",
  "fullstack",
  "machine learning",
  "ai",
  "security",
  "infrastructure",
  "devops",
  "digital",
  "web",
  "mobile",
  "ios",
  "android",
  "embedded",
  "firmware",
]);

const GENERIC_LEADERSHIP = alt([
  "engineering (?:managers?|directors?|leads?|heads?|leaders?)",
  "(?:head|director)\\s+of\\s+engineering",
  "(?:vp|svp|evp|vice president)\\s+(?:of\\s+)?engineering",
  "(?:staff|distinguished) engineers?",
]);

export const ALWAYS_OTHER: RoleRule[] = [
  {
    id: "sales",
    pattern: rx(
      `\\b${alt(["sales", "pre ?sales", "business development", "account (?:executive|manager|director)"])}\\b`,
    ),
  },
  {
    id: "customer-facing",
    pattern: rx(
      `\\b${alt(["customer (?:success|support|service|operations|onboarding|experience)", "(?<!software )solutions? architects?", "(?:solutions?|customer|field|applications?|technical account|partner solutions?) (?:engineers?|consultants?|specialists?)", "(?:customer|field|applications?|technical account|partner solutions?) architects?", "field"])}\\b`,
    ),
  },
  {
    id: "support",
    pattern: rx(
      `\\b${alt(["support (?:engineers?|analysts?|technicians?|specialists?|agents?|desk)", "help ?desk", "service desk", "(?:1st|2nd|3rd|first|second|third) line"])}\\b`,
    ),
  },
  {
    id: "recruiting",
    pattern: rx(
      `\\b${alt(["recruit\\w*", "talent", "sourcer", "resourcer", "headhunter", "staffing"])}\\b`,
    ),
  },
  {
    id: "non-software-developer",
    pattern: rx(
      `^(?=.*${DEVELOPER})(?=.*\\b${NON_SOFTWARE_DEVELOPER_WORDS}\\b)(?!.*\\b${TECH_SIGNAL}(?:\\b|\\s|$))`,
    ),
  },
  {
    id: "industrial-programmer",
    pattern: rx(
      `\\b(?:cnc|plc|cmm|robot|setter|machine|machinist)\\s+(?:\\w+\\s+)?programmers?\\b`,
    ),
  },
  {
    id: "non-engineering-function",
    pattern: rx(
      `\\b${alt(["product (?:managers?|owners?|designers?|marketing|directors?)", "(?:program|programme|project|account|marketing|operations|delivery) managers?", "designers?", "(?<!\\b(?:qa|test|testing|assurance|tester|automation)\\s)analysts?(?!\\s+(?:developers?|programmers?))", "scientists?", "researchers?", "accountants?", "counsel", "solicitors?", "lawyers?", "writers?", "trainers?", "teachers?", "lecturers?", "tutors?"])}\\b`,
    ),
  },
];

const STRONG_SOFTWARE = rx(
  `${alt([
    "\\bsoftware\\b",
    "\\bprogrammers?\\b",
    "\\bdevops\\b",
    "\\bsre\\b",
    "\\bsite reliability\\b",
    "\\bfirmware\\b",
    "\\bbackend\\b",
    "\\bfrontend\\b",
    "\\bfullstack\\b",
    "\\bmachine learning\\b",
    "\\bcloud\\b",
    "\\bios\\b",
    "\\bandroid\\b",
    "\\bsdet\\b",
    "\\bdata engineers?\\b",
    "\\bweb\\b",
    "\\bjava\\b",
    "\\bjavascript\\b",
    "\\btypescript\\b",
    "\\bpython\\b",
    "\\bgolang\\b",
    "\\bphp\\b",
    "\\bkotlin\\b",
    "\\breact\\b",
    "\\bangular\\b",
    "\\bvue\\b",
    "\\bnodejs\\b",
    "\\bsalesforce\\b",
    "\\bc#",
    "\\bc\\+\\+",
  ])}`,
);

export const OTHER_UNLESS_SOFTWARE: RoleRule[] = [
  {
    id: "non-software-discipline",
    pattern: rx(
      `\\b${alt(["mechanical", "civil", "electrical", "electronics?", "structural", "building services", "hvac", "mep", "maintenance", "process", "chemical", "manufacturing", "production", "gas", "heating", "plumbing", "rail", "highways?", "geotechnical", "water", "utilities", "nuclear", "marine", "construction", "facilit(?:y|ies)", "(?<!on )site(?! reliability)", "plant", "lift", "heat pumps?", "meters?", "metering", "renewables?", "(?<!next |new |future )generation", "hardware", "robotics", "energy"])}\\b`,
    ),
  },
  {
    id: "physical-security",
    pattern: rx(
      `\\b${alt(["fire", "alarms?", "cctv", "intruder", "access control", "physical", "security (?:systems|installation|service|maintenance) engineers?", "security installers?"])}\\b`,
    ),
  },
];

export const SOFTWARE_ENGINEERING: RoleRule[] = [
  { id: "software", pattern: rx(NEAR("software", SOFTWARE_NOUNS, 4)) },
  {
    id: "software-leadership",
    pattern: rx(
      `\\bsoftware\\s+${alt(["manager", "team lead", "team leader", "director", "lead", "head"])}\\b`,
    ),
  },
  { id: "developer", pattern: rx(DEVELOPER) },
  { id: "tech-term-role", pattern: rx(NEAR(TECH_TERMS, NOUNS, 2)) },
  {
    id: "mobile-developer",
    pattern: rx(
      `\\bmobile\\s+(?:\\w+\\s+)?(?:developers?|programmers?)\\b|\\bmobile\\s+(?:apps?|applications?)\\s+${gap(1)}${NOUNS}\\b`,
    ),
  },
  {
    id: "data-engineering",
    pattern: rx(
      `\\b${alt(["data (?:platform |pipeline |infrastructure |analytics |integration )?engineer\\w*", "analytics engineer\\w*", "dataops"])}\\b`,
    ),
  },
  {
    id: "qa-engineering",
    pattern: rx(
      `\\b${alt(["(?:qa|sdet|test automation|quality assurance|automation test|automation qa)\\s+(?:\\w+\\s+)?(?:engineers?|analysts?|testers?|leads?)", "(?:qa|test|testing|quality assurance|automation)\\s+analysts?", "automation testers?", "test engineers?\\s+automation", "software test\\w*", "test automation"])}\\b`,
    ),
  },
  {
    id: "engineer-then-tech",
    pattern: rx(
      `\\b${alt(["engineers?", "developers?"])}\\s+(?:of\\s+)?${alt(["embedded", "software", "firmware", "backend", "frontend", "fullstack", "devops", "cloud", "ios", "android", "web", "react", "angular", "vue", "nodejs", "java", "javascript", "typescript", "python", "golang", "php", "kotlin", "machine learning", "ai"])}\\b`,
    ),
  },
  {
    id: "engineering-leadership",
    pattern: rx(
      `\\b${alt(["(?:head|director)\\s+of\\s+(?:software|platform engineering|infrastructure|devops)", "(?:vp|svp|evp|vice president)\\s+(?:of\\s+)?(?:software|platform engineering|infrastructure|devops)", "cto", "chief technology officer", "software architects?"])}\\b`,
    ),
  },
  {
    id: "engineering-leadership-tech",
    pattern: rx(
      `\\b${GENERIC_LEADERSHIP}\\b.*\\b${TECH_WORDS}\\b|\\b${TECH_WORDS}\\b.*\\b${GENERIC_LEADERSHIP}\\b`,
    ),
  },
  {
    id: "tech-lead",
    pattern: rx(
      `\\b${alt(["software", TECH_TERMS])}\\s+(?:\\w+\\s+)?tech(?:nical)?\\s+lead\\b|\\btech(?:nical)?\\s+lead(?:\\s+\\w+){0,6}?\\s+${alt(["software", "cloud", "backend", "frontend", "fullstack", "web", "mobile", "devops", "platform", "data", "ai"])}\\b`,
    ),
  },
  {
    id: "standalone-acronym",
    pattern: rx(
      `\\b${alt(["sre", "sdet", "devops", "devsecops", "mlops", "dataops", "appsec"])}\\b`,
    ),
  },
  { id: "programmer", pattern: rx(`\\bprogrammers?\\b`) },
];

export const COMPANY_BOARD_LEADERSHIP: RoleRule = {
  id: "engineering-leadership-company-board",
  pattern: rx(`\\b${GENERIC_LEADERSHIP}\\b`),
};

function firstMatch(rules: RoleRule[], text: string): RoleRule | undefined {
  return rules.find((r) => r.pattern.test(text));
}

export function classifyNormalizedTitle(
  normalizedTitle: string,
  context: RoleContext = {},
): RoleClassification {
  const text = normalizedTitle.slice(0, MAX_TITLE_LENGTH);
  const blocked = firstMatch(ALWAYS_OTHER, text);
  if (blocked) return { category: "other", rule: `-${blocked.id}` };
  if (!STRONG_SOFTWARE.test(text)) {
    const discipline = firstMatch(OTHER_UNLESS_SOFTWARE, text);
    if (discipline) return { category: "other", rule: `-${discipline.id}` };
  }
  const hit = firstMatch(SOFTWARE_ENGINEERING, text);
  if (hit) return { category: "software_engineering", rule: `+${hit.id}` };
  if (
    context.sourceType &&
    COMPANY_BOARD_SOURCES.includes(context.sourceType) &&
    COMPANY_BOARD_LEADERSHIP.pattern.test(text)
  )
    return { category: "software_engineering", rule: `+${COMPANY_BOARD_LEADERSHIP.id}` };
  return { category: "other", rule: null };
}

export function classifyRole(title: string, context: RoleContext = {}): RoleClassification {
  return classifyNormalizedTitle(normalizeTitle(title.slice(0, MAX_TITLE_LENGTH)), context);
}

export function classifyRoleCategory(title: string, context: RoleContext = {}): RoleCategory {
  return classifyRole(title, context).category;
}
