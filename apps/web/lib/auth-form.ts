export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export type AuthMode = "signin" | "signup";

export interface AuthFields {
  name: string;
  email: string;
  password: string;
  confirm: string;
}

export type FieldErrors = Partial<Record<keyof AuthFields, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthFields(mode: AuthMode, f: AuthFields): FieldErrors {
  const errors: FieldErrors = {};
  if (!EMAIL.test(f.email.trim())) errors.email = "Enter a valid email address.";
  if (mode === "signin") {
    if (!f.password) errors.password = "Enter your password.";
    return errors;
  }
  if (f.name.trim().length === 0) errors.name = "Enter your name.";
  if (f.password.length < PASSWORD_MIN)
    errors.password = `Use at least ${PASSWORD_MIN} characters.`;
  else if (f.password.length > PASSWORD_MAX)
    errors.password = `Use at most ${PASSWORD_MAX} characters.`;
  if (f.confirm !== f.password) errors.confirm = "The passwords do not match.";
  return errors;
}

export function authErrorMessage(
  mode: AuthMode,
  error: { status?: number; code?: string; message?: string },
): string {
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error.status === 413)
    return "That request was too large. Check what you typed and try again.";
  if (error.status === 0 || error.status === undefined)
    return "Could not reach the server. Check your connection and try again.";
  if (error.code === "PASSWORD_TOO_SHORT") return `Use at least ${PASSWORD_MIN} characters.`;
  if (error.code === "PASSWORD_TOO_LONG") return `Use at most ${PASSWORD_MAX} characters.`;
  if (error.code === "INVALID_EMAIL") return "Enter a valid email address.";
  if (mode === "signin") {
    if (error.status === 401) return "Wrong email or password.";
    return "Could not sign in. Try again.";
  }
  if (error.status === 422)
    return "Could not create an account with those details. If you already have one, sign in instead.";
  return "Could not create the account. Try again.";
}

export function signInErrorNotice(code: string | undefined): string | null {
  if (!code) return null;
  if (code === "account_not_linked")
    return "Google could not be linked to the account that already uses this email. Try Google again, or sign in with your email and password if you have one.";
  return "Google sign-in did not finish. It may have been cancelled, or this account has not been invited yet. You can try again.";
}
