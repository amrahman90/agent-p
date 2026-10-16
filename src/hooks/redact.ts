export const REDACTED = "[REDACTED]";

export const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|api[_-]?key|authorization|cookie)/i;

/** Values that are secrets by their own form. */
const SECRET_FORMS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
  /\bsk-[A-Za-z0-9_-]{16,}/gu,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/gu,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/gu,
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/gu,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/gu,
];

const NAME =
  "(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|token|secret)";
/** name = value: quoted, or unquoted with a digit so that code stays as it is. */
const ASSIGNMENTS: readonly RegExp[] = [
  new RegExp(`(${NAME}["']?\\s*[=:]\\s*)(["'])[^"'\\r\\n]{4,}\\2`, "giu"),
  new RegExp(
    `(${NAME}["']?\\s*[=:]\\s*)(?=[^\\s"',;]*\\d)[^\\s"',;[\\]]{8,}`,
    "giu",
  ),
];
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/-]{12,}=*/gu;

export interface Redaction {
  readonly value: unknown;
  readonly count: number;
}

const redactText = (text: string): { value: string; count: number } => {
  let count = 0;
  let value = text;
  for (const form of SECRET_FORMS) {
    value = value.replace(form, () => {
      count += 1;
      return REDACTED;
    });
  }
  for (const rule of [...ASSIGNMENTS, BEARER]) {
    value = value.replace(rule, (_match, prefix: string) => {
      count += 1;
      return `${prefix}${REDACTED}`;
    });
  }
  return { value, count };
};

/** Replaces secrets in text and under sensitive names, at any depth. */
export const redactSecrets = (value: unknown): Redaction => {
  if (typeof value === "string") {
    return redactText(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map(redactSecrets);
    return {
      value: parts.map((part) => part.value),
      count: parts.reduce((sum, part) => sum + part.count, 0),
    };
  }
  if (typeof value === "object" && value !== null) {
    let count = 0;
    const entries = Object.entries(value).map(([key, nested]) => {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        count += 1;
        return [key, REDACTED] as const;
      }
      const part = redactSecrets(nested);
      count += part.count;
      return [key, part.value] as const;
    });
    return { value: Object.fromEntries(entries), count };
  }
  return { value, count: 0 };
};
