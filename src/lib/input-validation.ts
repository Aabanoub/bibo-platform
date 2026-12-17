/**
 * Utilities for validating that user-supplied text inputs (such as login email,
 * name, and password) are plain text rather than executable code or injection payloads.
 */

const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

const CODE_OR_INJECTION_PATTERNS: readonly RegExp[] = [
  // HTML / XML / script tags (e.g. <script>, <img onerror=...>, </div>)
  /<\/?[a-zA-Z][^>]*>/,
  // Inline script URI schemes or DOM event handlers
  /\b(?:javascript|vbscript|data)\s*:/i,
  /\bon(?:error|load|click|mouseover|focus|blur|submit|change|input)\s*=/i,
  // JavaScript / template-literal code patterns
  /\$\{[^}]*\}/,
  /\b(?:eval|Function|setTimeout|setInterval|alert|confirm|prompt|require|import)\s*\(/i,
  /\b(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=/,
  /\bfunction\s+[a-zA-Z_$][\w$]*\s*\(/,
  /=>\s*\{/,
  /\b(?:document|window|process)\.(?:cookie|location|env|exit)\b/i,
  // SQL comments, stacked statements, and common SQL injection clauses
  /--(?:\s|$)/,
  /\/\*[\s\S]*?\*\//,
  /;\s*(?:SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|EXEC|EXECUTE|UNION|TRUNCATE)\b/i,
  /\b(?:UNION\s+(?:ALL\s+)?SELECT|SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+.+\s+SET|DELETE\s+FROM|DROP\s+(?:TABLE|DATABASE|SCHEMA)|ALTER\s+TABLE|CREATE\s+(?:TABLE|USER|FUNCTION))\b/i,
  /(['"`])\s*(?:OR|AND)\s+\1?[a-zA-Z0-9_]+\1?\s*=\s*\1?[a-zA-Z0-9_]+/i,
  /\b(?:OR|AND)\s+1\s*=\s*1\b/i,
];

/**
 * Checks whether `value` is a plain-text string without control characters
 * or code/injection patterns (HTML/JS tags, script snippets, or SQL payloads).
 *
 * @param value - Unknown input value to validate.
 * @returns `true` if `value` is a safe plain-text string, otherwise `false`.
 */
export function isPlainTextInput(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  if (CONTROL_CHAR_REGEX.test(value)) {
    return false;
  }

  return !CODE_OR_INJECTION_PATTERNS.some((pattern) => pattern.test(value));
}

/**
 * Validates that `value` is a non-empty plain-text string (not code) and returns
 * a user-facing error message if invalid, or `null` when valid.
 *
 * @param value - Input value to validate.
 * @param fieldLabel - Human-readable field name for error messages (e.g. `'Password'`).
 * @param options - Optional validation settings (`allowEmpty` skips empty check).
 * @returns Error message string when invalid, or `null` when valid.
 */
export function validatePlainTextField(
  value: unknown,
  fieldLabel: string,
  options?: { allowEmpty?: boolean }
): string | null {
  if (typeof value !== 'string') {
    return `${fieldLabel} must be plain text.`;
  }

  if (!options?.allowEmpty && !value.trim()) {
    return `Please enter your ${fieldLabel.toLowerCase()}.`;
  }

  if (!isPlainTextInput(value)) {
    return `${fieldLabel} must be plain text and cannot contain code, HTML tags, or SQL commands.`;
  }

  return null;
}
