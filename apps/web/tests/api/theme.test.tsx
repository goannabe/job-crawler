import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, jest } from "@jest/globals";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeSwitch } from "@/components/theme-switch";
import { buildCsp } from "@/lib/csp";
import {
  applyTheme,
  parseTheme,
  THEME_COOKIE,
  THEME_COOKIE_MAX_AGE,
  themeCookie,
} from "@/lib/theme";

const read = (rel: string) => readFileSync(path.resolve(__dirname, rel), "utf8");

describe("parseTheme", () => {
  it.each(["light", "dark", "system"])("accepts %s", (v) => {
    expect(parseTheme(v)).toBe(v);
  });

  it.each([undefined, null, "", "Dark", "auto", "dark; x=1", "<script>"])(
    "falls back to system for %p",
    (v) => {
      expect(parseTheme(v)).toBe("system");
    },
  );
});

describe("themeCookie", () => {
  it("is readable by the client, lax, site-wide and lasts a year", () => {
    const c = themeCookie("dark", false);
    expect(c).toBe(`ujc-theme=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`);
    expect(THEME_COOKIE_MAX_AGE).toBe(31_536_000);
    expect(c).not.toMatch(/HttpOnly/i);
  });

  it("adds Secure on https", () => {
    expect(themeCookie("light", true)).toMatch(/; Secure$/);
  });
});

describe("applyTheme", () => {
  it("sets the cookie and the attribute on the root element", () => {
    const doc = { cookie: "", documentElement: { dataset: {} as DOMStringMap } };
    applyTheme("dark", doc as unknown as Document, true);
    expect(doc.cookie).toContain(`${THEME_COOKIE}=dark`);
    expect(doc.cookie).toContain("Secure");
    expect(doc.documentElement.dataset.theme).toBe("dark");
    applyTheme("system", doc as unknown as Document, false);
    expect(doc.documentElement.dataset.theme).toBe("system");
  });
});

describe("ThemeSwitch", () => {
  it("renders three labelled buttons and marks the current one pressed", () => {
    const html = renderToStaticMarkup(<ThemeSwitch initial="dark" />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Colour theme"');
    for (const label of ["Light", "Dark", "System"]) expect(html).toContain(`>${label}</span>`);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*title="Dark"/);
  });
});

jest.mock("next/headers", () => ({ cookies: jest.fn() }));
jest.mock("@/lib/session", () => ({ currentUser: async () => null }));
jest.mock("@ujc/core/services", () => ({
  isSupporter: async () => false,
  listSavedIndex: async () => [],
  scopeFor: () => ({}),
}));
jest.mock("@/components/client", () => ({ NavLinks: () => null }));
jest.mock("@/components/user-menu", () => ({ UserMenu: () => null }));
jest.mock("@/components/saved-jobs-context", () => ({
  SavedJobsProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("./../../app/globals.css", () => ({}), { virtual: true });

describe("root layout", () => {
  async function render(cookieValue: string | undefined) {
    const { cookies } = await import("next/headers");
    (cookies as unknown as jest.Mock<() => Promise<unknown>>).mockResolvedValue({
      get: (name: string) =>
        name === THEME_COOKIE && cookieValue !== undefined ? { value: cookieValue } : undefined,
    });
    const { default: RootLayout } = await import("@/app/layout");
    return renderToStaticMarkup(await RootLayout({ children: <p>hi</p> }));
  }

  it.each([
    ["dark", "dark"],
    ["light", "light"],
    ["system", "system"],
    [undefined, "system"],
    ["nonsense", "system"],
  ])("cookie %p renders data-theme=%s", async (cookie, expected) => {
    const html = await render(cookie);
    expect(html).toContain(`data-theme="${expected}"`);
    expect(html).not.toContain("<script");
  });
});

describe("theme styles and CSP", () => {
  const css = read("../../app/globals.css");

  it("matches an explicit dark theme and the system preference only when not overridden", () => {
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain("prefers-color-scheme: dark");
    expect(css).toContain(':root:not([data-theme="light"], [data-theme="dark"])');
  });

  it("keeps the production CSP free of unsafe-inline", () => {
    const csp = buildCsp({ nonce: "n", dev: false, https: true });
    expect(csp).not.toContain("unsafe-inline");
  });

  it("does not use localStorage or inline scripts for the theme", () => {
    for (const f of [
      "../../lib/theme.ts",
      "../../components/theme-switch.tsx",
      "../../app/layout.tsx",
    ]) {
      const src = read(f);
      expect(src).not.toMatch(/localStorage|dangerouslySetInnerHTML/);
    }
  });
});

describe("privacy page", () => {
  it("describes the theme cookie", () => {
    const page = read("../../app/privacy/page.tsx").replace(/\s+/g, " ");
    expect(page).toContain("colour theme");
    expect(page).toContain("light, dark or system");
    expect(page).toContain("never used for tracking");
  });
});
