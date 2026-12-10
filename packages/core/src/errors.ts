export class NotFoundError extends Error {
  readonly code: string;
  constructor(message: string, code = "not_found") {
    super(message);
    this.name = "NotFoundError";
    this.code = code;
  }
}

export class ConflictError extends Error {
  readonly code: string;
  readonly details?: unknown;
  constructor(message: string, code = "conflict", details?: unknown) {
    super(message);
    this.name = "ConflictError";
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends Error {
  readonly code: string;
  constructor(message: string, code = "bad_request") {
    super(message);
    this.name = "BadRequestError";
    this.code = code;
  }
}
