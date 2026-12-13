import { describe, expect, it } from "@jest/globals";
import { classifyRole, classifyRoleCategory, ROLE_CATEGORIES } from "./role-category";

const SOFTWARE_ENGINEERING = [
  "Software Engineer",
  "Senior Software Engineer (Backend, Python)",
  "Graduate Software Developer",
  "Junior Software Engineer",
  "Staff Software Engineer, Event Streaming Systems",
  "Principal Software Engineer",
  "Lead Software Developer",
  "Software Engineer II - Android",
  "Software Development Engineer in Test (SDET)",
  "SDE II",
  "SWE, Infrastructure",
  "Backend Engineer",
  "Senior Back-End Developer",
  "Frontend Developer (React)",
  "Front End Engineer",
  "Full Stack Developer",
  "Fullstack Engineer - TypeScript",
  "Senior Full-Stack Software Engineer",
  "Web Developer",
  "Trainee Web Developer",
  "iOS Developer",
  "Android Engineer",
  "React Native Developer",
  "Senior Java Developer",
  "Python Engineer",
  "C# Developer .NET Core",
  ".NET Software Engineer",
  "Golang Backend Engineer",
  "Salesforce Developer",
  "DevOps Engineer",
  "Dev Ops Engineer",
  "Cloud DevOps Engineer",
  "Trainee DevOps Engineer | No experience needed (Ref: 7501)",
  "Site Reliability Engineer",
  "Senior SRE",
  "Platform Engineer",
  "Power Platform Engineer",
  "Infrastructure Engineer",
  "Cloud Infrastructure Engineer",
  "Cloud Engineer",
  "Cloud Network Engineer",
  "Network Automation Engineer",
  "AWS Cloud Architect",
  "Data Engineer",
  "Senior Data Platform Engineer",
  "Analytics Engineer",
  "Machine Learning Engineer II",
  "ML Ops Engineer",
  "MLOps Engineer",
  "AI Engineer",
  "Chief AI Engineer",
  "Applied AI Engineer",
  "Forward Deployed Software Engineer - UK Government",
  "QA Engineer",
  "Senior QA Automation Engineer",
  "Test Automation Engineer",
  "SDET",
  "Software Test Lead",
  "Software Quality Assurance Engineer (Safety-Critical)",
  "Security Engineer",
  "Application Security Engineer",
  "Principal Product Security Engineer",
  "Cyber Security Engineer",
  "Embedded Software Engineer",
  "Embedded Linux Engineer",
  "Firmware Engineer",
  "Senior Firmware Developer",
  "Engineering Manager - Data Platform",
  "Senior Engineering Manager - Information Technology",
  "Software Engineering Manager",
  "Machine Learning Engineering Manager",
  "Head of Engineering, Software Platform",
  "Director of Engineering - Platform",
  "VP Engineering, Software",
  "Head of Software",
  "CTO",
  "Chief Technology Officer",
  "Staff Engineer - Content Platform",
  "Software Developer",
  "Web Developer",
  "Full Stack Developer",
  ".NET Developer",
  "Python Developer",
  "Salesforce Developer",
  "Game Developer",
  "Front End Developer - Energy Tech",
  "Project Software Developer",
  "Java Developer - Manufacturing",
  "Software Technical Lead",
  "Java Tech Lead",
  "Senior Mobile Engineer (React Native)",
  "Research Engineer - Machine Learning",
  "Platform Engineer on site in Leeds",
  "Mobile Developer",
  "Mobile App Engineer",
  "Mobile Software Engineer",
  "Senior Mobile Engineer (iOS)",
  "Test Analyst",
  "QA Analyst",
  "Quality Assurance Analyst",
  "QA Automation Analyst",
  "Software Test Analyst",
  "Technical Test Analyst",
  "Automation Tester",
  "Test Engineer - Automation",
  "Developer",
  "Senior Developer",
  "Junior Developer",
  "Graduate Developer",
  "Trainee Developer",
  "Lead Developer",
  "Application Developer",
  "Systems Developer",
  "Analyst Developer",
  "Analyst Programmer",
  "Software Solutions Architect",
  "Security Software Engineer",
  "Cloud Security Engineer",
  "Infrastructure Engineer - AWS",
  "Technical Lead (Software / Cloud)",
  "Tech Lead - Backend",
  "Software Architect",
  "Staff Software Engineer / Architect",
  "Programmer",
  "Senior Server-side Engineer",
  "Software Developer Apprentice",
  "Software Engineer, Internship",
  "Software Engineer - London / Hybrid",
  "Software Engineer (f/m/d)",
  "Software Engineer - up to £70,000 + Bonus - Ipswich",
  "PLC Software Engineer",
  "Embedded Software & Electronics Engineer",
];

const OTHER = [
  "Sales Engineer",
  "Senior Sales Engineer - Cloud",
  "Pre-Sales Engineer",
  "Presales Solutions Engineer",
  "Solutions Engineer",
  "Solution Architect",
  "Solutions Architect",
  "Project Developer",
  "Renewables Project Developer",
  "Senior Project Developer - Solar",
  "Solar Developer",
  "Wind Farm Developer",
  "Energy Developer",
  "Battery Storage Developer",
  "Developer - Land",
  "Developer (Residential)",
  "Land & New Homes Developer",
  "Land and Planning Developer",
  "Hotel Developer",
  "Menu Developer",
  "Flavour Developer",
  "Fragrance Developer",
  "Instructional Developer",
  "eLearning Developer",
  "Workforce Developer",
  "Skills Developer",
  "People Developer",
  "Franchise Developer",
  "Account Developer",
  "Territory Developer",
  "Area Developer",
  "Regional Developer",
  "Partner Developer",
  "Store Developer",
  "Developer Executive",
  "Developer Manager",
  "Grant Developer",
  "Membership Developer",
  "Mechanical Developer",
  "Engineering Manager - Mechanical",
  "Engineering Manager (Manufacturing)",
  "Engineering Manager, Production",
  "Engineering Manager - Facilities",
  "Site Engineering Manager",
  "Engineering Lead - Process",
  "Engineering Director",
  "Engineering Manager",
  "Head of Engineering",
  "CTO - Construction",
  "Infrastructure Engineer (Civil)",
  "Infrastructure Engineer - Water",
  "Head of Infrastructure, Water",
  "Platform Engineer, Rail",
  "Mobile Engineer (Gas)",
  "Build Engineer - Construction",
  "Mobile Engineer",
  "Multi-Skilled Mobile Engineer",
  "Mobile Plant Engineer",
  "Mobile Lift Engineer",
  "Mobile Service Engineer",
  "Mobile Engineer - Air Conditioning",
  "CNC Programmer",
  "CNC Setter Programmer",
  "PLC Programmer",
  "CMM Programmer",
  "Robot Programmer",
  "Property Developer",
  "Land Developer",
  "Business Developer",
  "Learning Developer",
  "Product Developer",
  "Security Systems Engineer",
  "Security Installation Engineer",
  "Security Service Engineer",
  "Security Engineer - Physical",
  "Quality Analyst - Contact Centre",
  "Customer Engineer",
  "Field Engineer",
  "Field Service Engineer",
  "Software Sales Executive",
  "Software Sales",
  "Technical Account Manager",
  "Technical Recruiter",
  "Engineering Recruiter",
  "Recruitment Consultant – Software",
  "Senior Talent Partner - Engineering",
  "Software Recruiter",
  "Technical Support Engineer",
  "Support Engineer",
  "Software Support Engineer",
  "Application Support Engineer",
  "IT Support Engineer",
  "1st Line Support Engineer",
  "Service Desk Analyst",
  "Helpdesk Engineer",
  "Customer Success Engineer",
  "Customer Support Engineer",
  "Electrical Engineer",
  "Senior Mechanical Engineer",
  "Civil Engineer",
  "Civil Infrastructure Engineer",
  "Water Infrastructure Engineer",
  "Structural Engineer",
  "Building Services Engineer",
  "HVAC Engineer",
  "Maintenance Engineer",
  "Process Engineer",
  "Chemical Engineer",
  "Manufacturing Engineer",
  "Production Engineer",
  "Quality Engineer",
  "Engineer – Gas",
  "Gas Engineer",
  "Heat Pump Engineer",
  "Fire and Security Engineer",
  "Security Systems Engineer - Fire Alarm",
  "Mechanical Engineering Manager",
  "Network Engineer",
  "Lead Network Engineer",
  "Systems Engineer",
  "Desktop Engineer",
  "Test Engineer",
  "Flight Test Engineer",
  "Project Engineer",
  "Hardware Engineer",
  "Product Manager",
  "Senior Product Manager - Data Platform",
  "Technical Product Manager",
  "Product Owner",
  "Technical Program Manager",
  "Project Manager - Software Delivery",
  "Product Designer",
  "UX Designer",
  "Data Analyst",
  "Data Scientist",
  "Senior Data Scientist",
  "Business Analyst",
  "Business Systems Analyst",
  "Research Scientist - Machine Learning",
  "HR Business Partner",
  "Finance Manager",
  "Operations Manager",
  "Marketing Manager",
  "Account Executive",
  "Business Development Manager",
  "Solicitor",
  "Legal Counsel",
  "Technical Writer",
  "Electrician",
  "Plumber",
  "Warehouse Operative",
  "Customer Service Advisor",
  "Software Product Marketing Manager",
  "Data Director, Payments",
  "Data Science Manager",
  "Credit Model Validation Manager (Machine Learning & NPV Models)",
  "AI Research and Development Engineer (KTP Associate)",
  "Head of Hardware (Electronics)",
  "Engineering Technician",
  "Site Reliability Operations Analyst",
  "",
];

describe("classifyRoleCategory", () => {
  it("lists the categories", () => {
    expect(ROLE_CATEGORIES).toEqual(["software_engineering", "other"]);
  });

  it.each(SOFTWARE_ENGINEERING)("%s is software engineering", (title) => {
    expect(classifyRoleCategory(title)).toBe("software_engineering");
  });

  it.each(OTHER)("%j is other", (title) => {
    expect(classifyRoleCategory(title)).toBe("other");
  });
});

describe("classifyRole", () => {
  it("lets exclusions beat inclusions", () => {
    expect(classifyRole("Software Sales Engineer")).toEqual({
      category: "other",
      rule: "-sales",
    });
    expect(classifyRole("Technical Recruiter - Software Engineers").category).toBe("other");
    expect(classifyRole("Software Support Engineer").rule).toBe("-support");
  });

  it("drops non-software disciplines unless the title says software", () => {
    expect(classifyRole("Civil Infrastructure Engineer").rule).toBe("-non-software-discipline");
    expect(classifyRole("Electrical Software Engineer").category).toBe("software_engineering");
  });

  it("treats generic engineering leadership as software only with a tech word or on a company board", () => {
    expect(classifyRoleCategory("Engineering Manager")).toBe("other");
    expect(classifyRoleCategory("Engineering Manager II", { sourceType: "greenhouse" })).toBe(
      "software_engineering",
    );
    expect(classifyRoleCategory("Head of Engineering, Cards", { sourceType: "lever" })).toBe(
      "software_engineering",
    );
    expect(classifyRoleCategory("Engineering Manager", { sourceType: "reed" })).toBe("other");
    expect(classifyRoleCategory("Engineering Manager", { sourceType: "apify" })).toBe("other");
    expect(
      classifyRoleCategory("Engineering Manager - Mechanical", { sourceType: "greenhouse" }),
    ).toBe("other");
    expect(classifyRoleCategory("Engineering Director", { sourceType: "jsonld" })).toBe("other");
  });

  it.each([
    ["Engineering Manager (Heat Pumps)", "lever"],
    ["Head of Engineering - Heat Pumps", "lever"],
    ["Engineering Manager - Smart Meters", "lever"],
    ["Staff Engineer - Metering", "lever"],
    ["Head of Engineering, Renewables", "lever"],
    ["Head of Engineering - Generation", "lever"],
    ["Engineering Manager - Hardware", "lever"],
    ["Engineering Manager - Robotics", "lever"],
    ["Engineering Manager - Hardware", "greenhouse"],
  ] as const)("keeps %s from a %s board out of software engineering", (title, sourceType) => {
    expect(classifyRoleCategory(title, { sourceType })).toBe("other");
  });

  it.each([
    ["Engineering Manager, Payments", "greenhouse"],
    ["Engineering Manager II", "greenhouse"],
    ["Staff Engineer - Content Platform", "lever"],
    ["Head of Engineering, Cards", "lever"],
  ] as const)("counts %s from a %s board", (title, sourceType) => {
    expect(classifyRoleCategory(title, { sourceType })).toBe("software_engineering");
  });

  it("sees discipline words after the role as well as before it", () => {
    expect(classifyRole("Infrastructure Engineer (Civil)").rule).toBe("-non-software-discipline");
    expect(classifyRole("Backend Engineer - Water Utilities").category).toBe(
      "software_engineering",
    );
    expect(classifyRole("Site Reliability Engineer").category).toBe("software_engineering");
  });

  it("keeps long titles bounded", () => {
    const long = `Engineer ${"x ".repeat(5000)}`;
    expect(classifyRole(long).category).toBe("other");
    expect(classifyRole(`Technical Lead ${"word ".repeat(5000)}software`).category).toBe("other");
  });

  it("reports the rule that matched", () => {
    expect(classifyRole("Senior Software Engineer").rule).toBe("+software");
    expect(classifyRole("Warehouse Operative").rule).toBeNull();
  });

  it("ignores location, mode and salary noise in the title", () => {
    expect(classifyRoleCategory("Backend Engineer - £60k - £70k - London (Hybrid)")).toBe(
      "software_engineering",
    );
    expect(classifyRoleCategory("Sales Manager - Remote")).toBe("other");
  });
});
