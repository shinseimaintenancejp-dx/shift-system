export const MAX_GENBA_NAME_LENGTH = 120;
export const MAX_SHIFT_CODE_NAME_LENGTH = 30;

/** Counts visible Unicode code points (so 1 Japanese character or 1 ASCII char = 1). */
export function countChars(value: string): number {
  return Array.from(value).length;
}

/**
 * Generates an initial shift display name suggestion from a Genba name.
 * Even when the Genba name is very long (e.g. 50+ chars), keeps the initial
 * suggestion compact so it fits comfortably within MAX_SHIFT_CODE_NAME_LENGTH (20).
 */
export function buildSuggestedShiftCodeName(genbaName: string): string {
  const trimmed = genbaName.trim();
  const chars = Array.from(trimmed);
  // Leave room (~6 chars) for hours/suffix such as " 7.5H" or " 夜勤"
  const maxPrefix = MAX_SHIFT_CODE_NAME_LENGTH - 6;
  if (chars.length <= maxPrefix) {
    return `${trimmed} `;
  }
  return `${chars.slice(0, maxPrefix).join('')} `;
}
