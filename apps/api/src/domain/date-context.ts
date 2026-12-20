import { DomainValidationError } from "./errors.js";

/** Validates an explicit ISO calendar date without converting it through UTC. */
export function assertLocalDate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new DomainValidationError("localDate must be an ISO calendar date");
  }
  const [year, month, day] = value.split("-").map(Number);
  if (![year, month, day].every(Number.isInteger)) {
    throw new DomainValidationError("localDate must be a valid calendar date");
  }
  const candidate = new Date(Date.UTC(year!, month! - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month! - 1 ||
    candidate.getUTCDate() !== day
  ) {
    throw new DomainValidationError("localDate must be a valid calendar date");
  }
}

/** Validates an IANA timezone supported by the running JavaScript runtime. */
export function assertIanaTimezone(value: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
  } catch {
    throw new DomainValidationError("timezone must be a valid IANA timezone");
  }
}

/** Returns the offset in whole minutes at the given instant, including DST. */
export function offsetMinutesAt(instant: string, timezone: string): number | null {
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
      .formatToParts(new Date(instant)).find((part) => part.type === "timeZoneName")?.value;
    if (offset === "GMT") return 0;
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(offset ?? "");
    return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : null;
  } catch {
    return null;
  }
}
