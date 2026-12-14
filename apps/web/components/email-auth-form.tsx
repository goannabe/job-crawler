"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { authClient } from "@/lib/auth-client";
import {
  authErrorMessage,
  PASSWORD_MAX,
  PASSWORD_MIN,
  validateAuthFields,
  type AuthMode,
  type FieldErrors,
} from "@/lib/auth-form";

export function EmailAuthForm({ returnTo }: { returnTo: string }) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const id = useId();

  function switchMode(next: AuthMode) {
    setMode(next);
    setFieldErrors({});
    setFormError(null);
    setPassword("");
    setConfirm("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const errors = validateAuthFields(mode, { name, email, password, confirm });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setBusy(true);
    try {
      const res =
        mode === "signin"
          ? await authClient.signIn.email({ email: email.trim(), password })
          : await authClient.signUp.email({ name: name.trim(), email: email.trim(), password });
      if (res.error) {
        setBusy(false);
        setFormError(
          authErrorMessage(mode, {
            status: res.error.status,
            code: res.error.code,
            message: res.error.message,
          }),
        );
        return;
      }
    } catch {
      setBusy(false);
      setFormError(authErrorMessage(mode, { status: 0 }));
      return;
    }
    window.location.assign(returnTo);
  }

  const field = (key: keyof FieldErrors) => ({
    "aria-invalid": fieldErrors[key] ? true : undefined,
    "aria-describedby": fieldErrors[key] ? `${id}-${key}-error` : undefined,
  });
  const fieldError = (key: keyof FieldErrors) =>
    fieldErrors[key] && (
      <p id={`${id}-${key}-error`} className="mt-1 text-xs text-danger">
        {fieldErrors[key]}
      </p>
    );
  const signup = mode === "signup";

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <h2 className="text-base font-semibold text-fg">
        {signup ? "Create an account" : "Sign in with email"}
      </h2>
      {signup && (
        <div>
          <label htmlFor={`${id}-name`} className="block text-sm font-medium text-body">
            Name
          </label>
          <input
            id={`${id}-name`}
            className="input mt-1"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            {...field("name")}
          />
          {fieldError("name")}
        </div>
      )}
      <div>
        <label htmlFor={`${id}-email`} className="block text-sm font-medium text-body">
          Email
        </label>
        <input
          id={`${id}-email`}
          className="input mt-1"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          {...field("email")}
        />
        {fieldError("email")}
      </div>
      <div>
        <label htmlFor={`${id}-password`} className="block text-sm font-medium text-body">
          Password
        </label>
        <input
          id={`${id}-password`}
          className="input mt-1"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          maxLength={PASSWORD_MAX + 1}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          {...field("password")}
        />
        {signup && !fieldErrors.password && (
          <p className="mt-1 text-xs text-muted">At least {PASSWORD_MIN} characters.</p>
        )}
        {fieldError("password")}
      </div>
      {signup && (
        <div>
          <label htmlFor={`${id}-confirm`} className="block text-sm font-medium text-body">
            Confirm password
          </label>
          <input
            id={`${id}-confirm`}
            className="input mt-1"
            type="password"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX + 1}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            {...field("confirm")}
          />
          {fieldError("confirm")}
        </div>
      )}
      {formError && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={busy || !ready}>
        {busy
          ? signup
            ? "Creating account…"
            : "Signing in…"
          : signup
            ? "Create account"
            : "Sign in"}
      </button>
      <p className="text-sm text-soft">
        {signup ? "Already have an account? " : "New here? "}
        <button
          type="button"
          className="font-medium text-brand-link underline"
          onClick={() => switchMode(signup ? "signin" : "signup")}
        >
          {signup ? "Sign in" : "Create an account"}
        </button>
      </p>
    </form>
  );
}
