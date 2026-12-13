"use client";

import { useState, type ReactNode } from "react";
import { applyTheme, THEMES, type Theme } from "@/lib/theme";

const LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };

const ICON: Record<Theme, ReactNode> = {
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  dark: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  system: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
};

export function ThemeSwitch({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);

  const choose = (next: Theme) => {
    applyTheme(next, document, window.location.protocol === "https:");
    setTheme(next);
  };

  return (
    <div
      role="group"
      aria-label="Colour theme"
      className="inline-flex shrink-0 rounded-lg border border-line-strong bg-surface p-0.5"
    >
      {THEMES.map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          title={LABEL[t]}
          onClick={() => choose(t)}
          className={`grid size-7 place-items-center rounded-md transition focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none ${
            theme === t
              ? "bg-inverse text-on-inverse"
              : "text-soft hover:bg-surface-sunken hover:text-fg"
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {ICON[t]}
          </svg>
          <span className="sr-only">{LABEL[t]}</span>
        </button>
      ))}
    </div>
  );
}
