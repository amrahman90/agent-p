import { z } from "zod";

/**
 * The pattern groups of the design notes (KNOWLEDGE.md, F4.2). Four
 * expressions were corrected so that they match what their comment says; the
 * two patterns that only the short list in E2.5 had are added.
 */
const COMMAND_PATTERNS = {
  file_destruction: [
    // rm with both r and f, in any order, on /, ~ or hidden files
    /\brm\s+(?=(?:-\w+\s+)*-\w*r)(?=(?:-\w+\s+)*-\w*f)(?:-\w+\s+)+(?:\/|~|\.\*)/iu,
    /\bdel\s+(?:\/[fqs]\s+)+/iu,
    /\bformat\s+[a-z]:/iu,
    /\bshred\s+-u/u,
    />\s*\/dev\/sd/u,
  ],
  data_destruction: [
    /\bDROP\s+TABLE\b/iu,
    /\bDELETE\s+FROM\s+[\w."`]+\s*(?:;|$)/imu, // without WHERE
    /\bTRUNCATE\s+TABLE\b/iu,
    /\bDROP\s+DATABASE\b/iu,
  ],
  credential_exposure: [
    /--password\s*[= ]\s*['"]?[^\s'"]+/iu,
    /\bapi[_-]?key\s*[=:]\s*['"][^'"]+['"]/iu,
    /\bsecret[_-]?key\s*[=:]\s*['"][^'"]+['"]/iu,
    /(?:^|[\s/\\])\.env(?:\.\w+)?\s*$/mu,
  ],
  network_exposure: [
    /\bcurl\s+(?:.*\s)?https?:/iu,
    /\bwget\s+(?:.*\s)?https?:/iu,
    /\bnc\s+-[elvp]/u,
    /\bcurl\b.*\|\s*(?:ba|z)?sh\b/iu,
    /\bexec\s*\(\s*['"]rm/iu,
  ],
  privilege_escalation: [
    /\bchmod\s+(?:-R\s+)?777\b/u,
    /\bchown\s+(?:-R\s+)?\w+:\w+\s+\//u,
    /\bsudo\s+rm\b/u,
    /:\s*\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/u, // fork bomb
  ],
} as const satisfies Record<string, readonly RegExp[]>;

export type CommandPatternGroup = keyof typeof COMMAND_PATTERNS;

export const commandPatternSetSchema = z.enum([
  "off",
  "minimal",
  "standard",
  "paranoid",
]);
export type CommandPatternSet = z.infer<typeof commandPatternSetSchema>;

const PATTERN_SETS: Record<CommandPatternSet, readonly CommandPatternGroup[]> =
  {
    off: [],
    minimal: ["file_destruction"],
    standard: ["file_destruction", "data_destruction", "credential_exposure"],
    paranoid: [
      "file_destruction",
      "data_destruction",
      "credential_exposure",
      "network_exposure",
      "privilege_escalation",
    ],
  };

const stringsIn = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(stringsIn)
    : [];
};

/** Returns the group of the first dangerous command, if there is one. */
export const findDangerousCommand = (
  toolInput: unknown,
  set: CommandPatternSet,
): CommandPatternGroup | undefined => {
  // The values themselves: in JSON text, quotes and line ends are escaped.
  const texts = stringsIn(toolInput);
  return PATTERN_SETS[set].find((group) =>
    COMMAND_PATTERNS[group].some((pattern) =>
      texts.some((text) => pattern.test(text)),
    ),
  );
};
