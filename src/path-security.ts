import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

const SAFE_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

const normalizeForComparison = (value: string): string => {
  return process.platform === "win32" ? value.toLowerCase() : value;
};

const isWithinRoot = (rootPath: string, candidatePath: string): boolean => {
  const normalizedRoot = normalizeForComparison(rootPath);
  const normalizedCandidate = normalizeForComparison(candidatePath);

  if (normalizedRoot === normalizedCandidate) {
    return true;
  }

  return normalizedCandidate.startsWith(`${normalizedRoot}${sep}`);
};

export const sanitizePathIdentifier = (
  value: string,
  options?: {
    readonly label?: string;
    readonly maxLength?: number;
  },
): string => {
  const label = options?.label ?? "identifier";
  const maxLength = options?.maxLength ?? 128;
  const normalized = value.trim();

  if (normalized.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }

  if (normalized.includes("\0")) {
    throw new Error(`${label} contains invalid null byte`);
  }

  if (normalized.length > maxLength) {
    throw new Error(`${label} exceeds max length of ${maxLength}`);
  }

  if (
    normalized === "." ||
    normalized === ".." ||
    !SAFE_IDENTIFIER_PATTERN.test(normalized)
  ) {
    throw new Error(
      `${label} may only contain letters, numbers, '.', '-', '_'`,
    );
  }

  return normalized;
};

export const resolvePathWithinRoot = (
  rootPath: string,
  ...relativeSegments: readonly string[]
): string => {
  if (rootPath.includes("\0")) {
    throw new Error("root path contains invalid null byte");
  }

  for (const segment of relativeSegments) {
    if (segment.includes("\0")) {
      throw new Error("path segment contains invalid null byte");
    }
  }

  const resolvedRoot = resolve(rootPath);
  const resolvedCandidate = resolve(resolvedRoot, ...relativeSegments);

  if (!isWithinRoot(resolvedRoot, resolvedCandidate)) {
    throw new Error("resolved path escapes configured root");
  }

  return resolvedCandidate;
};

/** Follows links in the part of a path that exists. */
const realPathOf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch (error: unknown) {
    const parent = dirname(path);
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === path) {
      throw error;
    }
    return join(realPathOf(parent), basename(path));
  }
};

/** Like resolvePathWithinRoot, but a link cannot lead outside either. */
export const resolveRealPathWithinRoot = (
  rootPath: string,
  ...relativeSegments: readonly string[]
): string => {
  const resolved = resolvePathWithinRoot(rootPath, ...relativeSegments);
  const real = realPathOf(resolved);
  if (!isWithinRoot(realPathOf(resolve(rootPath)), real)) {
    throw new Error("resolved path escapes configured root through a link");
  }
  return real;
};
