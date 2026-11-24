export const EMPLOYEE_CODE_LENGTH = 5;
export const SYSTEM_ACCOUNT_PREFIX = 'S';
export const SYSTEM_ACCOUNT_DIGITS = 5;

/**
 * Converts full-width ASCII digits (０-９) often typed under Japanese IME
 * into standard half-width ASCII digits (0-9).
 */
export function toHalfWidthDigits(value: string): string {
  return value.replace(/[０-９]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30)
  );
}

/**
 * Validates and normalizes an employee code (社員番号):
 * - Must consist strictly of 1 to 5 numeric digits (half-width or full-width).
 * - Automatically left-pads with '0' to reach exactly 5 digits (e.g. "25" -> "00025", "1013" -> "01013").
 * - Returns `null` if empty, > 5 digits, or contains non-digit characters.
 */
export function normalizeEmployeeCode(raw: string): string | null {
  const cleaned = toHalfWidthDigits(raw.trim());
  if (!/^\d{1,5}$/.test(cleaned)) {
    return null;
  }
  return cleaned.padStart(EMPLOYEE_CODE_LENGTH, '0');
}

/**
 * Formats a sequential number into the standard account Login ID format:
 * Prefix "S" + 5 zero-padded digits (e.g. 1 -> "S00001", 12 -> "S00012").
 */
export function formatSystemAccountLoginId(seq: number): string {
  return `${SYSTEM_ACCOUNT_PREFIX}${String(Math.max(1, Math.trunc(seq))).padStart(SYSTEM_ACCOUNT_DIGITS, '0')}`;
}

/**
 * Extracts the numeric sequence from an existing "S" + digits Login ID
 * (e.g. "S00001" -> 1, "S00125" -> 125), or returns `null` if non-matching.
 */
export function parseSystemAccountSeq(loginId: string): number | null {
  const m = loginId.trim().match(/^S(\d{5,})$/);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Normalizes S-prefixed account Login IDs entered at login (e.g. "s1" -> "S00001",
 * "s00003" -> "S00003", "Ｓ０００１２" -> "S00012"). Returns `null` if not S + 1..5 digits.
 */
export function normalizeSystemAccountLoginId(raw: string): string | null {
  const cleaned = toHalfWidthDigits(raw.trim()).replace(/^[ｓＳ]/, 'S');
  const m = cleaned.match(/^[sS](\d{1,5})$/);
  if (!m) return null;
  const seq = Number(m[1]);
  if (!Number.isSafeInteger(seq) || seq <= 0) return null;
  return formatSystemAccountLoginId(seq);
}
