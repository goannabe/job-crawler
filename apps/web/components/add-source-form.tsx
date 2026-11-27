"use client";

import { useActionState, useRef, useState } from "react";
import { addSource, type AddSourceState } from "@/app/actions";
import { SubmitButton } from "./client";

interface CatalogEntry {
  type: string;
  label: string;
  description: string;
  requiredEnv: string[];
  exampleConfig: unknown;
}

export function AddSourceForm({ catalog }: { catalog: CatalogEntry[] }) {
  const [type, setType] = useState(
    catalog.find((c) => c.type === "greenhouse")?.type ?? catalog[0]!.type,
  );
  const entry = catalog.find((c) => c.type === type)!;
  const configRef = useRef<HTMLTextAreaElement>(null);
  const [state, action] = useActionState<AddSourceState, FormData>(addSource, {});

  return (
    <form action={action} className="card space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Add a source</h2>
        <p className="text-sm text-gray-600">
          Any company on Greenhouse or Lever, a keyword search on Adzuna/Reed, or a careers page
          with JSON-LD.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-gray-700">Type</span>
          <select
            name="type"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              const next = catalog.find((c) => c.type === e.target.value);
              if (configRef.current && next)
                configRef.current.value = JSON.stringify(next.exampleConfig, null, 2);
            }}
            className="input"
          >
            {catalog.map((c) => (
              <option key={c.type} value={c.type}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-gray-700">Name</span>
          <input name="name" required placeholder="e.g. Acme (Greenhouse)" className="input" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-gray-700">Key</span>
          <input
            name="key"
            required
            placeholder="e.g. greenhouse-acme"
            pattern="[a-z0-9][a-z0-9-]{1,60}"
            className="input font-mono"
          />
        </label>
      </div>

      <p className="text-xs text-gray-500">
        {entry.description}
        {entry.requiredEnv.length > 0 && (
          <>
            {" "}
            Requires <code>{entry.requiredEnv.join(", ")}</code> in <code>.env</code>.
          </>
        )}
      </p>

      <label className="block space-y-1 text-sm">
        <span className="font-medium text-gray-700">Config (JSON)</span>
        <textarea
          ref={configRef}
          name="config"
          rows={6}
          defaultValue={JSON.stringify(entry.exampleConfig, null, 2)}
          className="input font-mono text-xs"
          spellCheck={false}
        />
      </label>

      <div className="flex items-center justify-between gap-3">
        <p className={`text-sm ${state.error ? "text-red-600" : "text-emerald-700"}`} role="status">
          {state.error ?? (state.ok ? "Source added." : "")}
        </p>
        <SubmitButton className="btn btn-primary" pendingLabel="Adding…">
          Add source
        </SubmitButton>
      </div>
    </form>
  );
}
