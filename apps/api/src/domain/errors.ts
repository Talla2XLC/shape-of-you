/** Base error carrying the stable HTTP status and public application code. */
export class ApplicationError extends Error {
  public constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = "ApplicationError";
  }
}

/** Indicates that input violates a domain or cursor validation rule. */
export class DomainValidationError extends ApplicationError {
  public constructor(message: string) {
    super(message, 400, "VALIDATION_ERROR");
    this.name = "DomainValidationError";
  }
}

/** Indicates that a requested domain resource does not exist. */
export class NotFoundError extends ApplicationError {
  public constructor(message: string) {
    super(message, 404, "NOT_FOUND");
    this.name = "NotFoundError";
  }
}

/** Indicates that a command conflicts with the current immutable fact graph. */
export class ConflictError extends ApplicationError {
  public constructor(message: string) {
    super(message, 409, "CONFLICT");
    this.name = "ConflictError";
  }
}

/** A prior Meal fact belongs to a lineage that has been withdrawn. */
export class MealWithdrawnError extends ConflictError {
  public constructor() {
    super("Meal was withdrawn");
    this.name = "MealWithdrawnError";
  }
}

/** Indicates that source facts changed before an immutable assessment snapshot was stored. */
export class DailyAssessmentEvidenceChangedError extends Error {
  public constructor() {
    super("Daily assessment evidence changed during composition");
    this.name = "DailyAssessmentEvidenceChangedError";
  }
}
