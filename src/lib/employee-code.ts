export const EMPLOYEE_CODE_LENGTH = 5;
export const SYSTEM_ACCOUNT_PREFIX = 'S';
export const SYSTEM_ACCOUNT_DIGITS = 5;
export const MIN_LOGIN_NAME_LENGTH = 3;
export const MAX_LOGIN_NAME_LENGTH = 32;
export const LOGIN_NAME_RULE_HINT =
  '半角英数字（a-z, 0-9）と記号（. _ -）で3〜32文字（先頭・末尾は英数字、記号の連続不可）';
export const RESERVED_LOGIN_NAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'superuser',
  'null',
  'undefined',
  'guest',
  'anonymous',
  'login',
  'logout',
  'api',
]);
export const PRODUCTION_LOGIN_URL = 'https://shift.shinsei-maintenance.co.jp/login';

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

/**
 * Normalizes a free-form login name for case-insensitive, NFKC-normalized lookup & uniqueness.
 */
export function normalizeLoginNameKey(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

/**
 * Validates and normalizes an optional `loginName` (`ログイン名`) using
 * community-standard identifier rules:
 * - Empty/whitespace returns `{ loginName: null, loginNameKey: null }`.
 * - Rejects control chars, whitespace, non-ASCII, length outside 3..32,
 *   leading/trailing separators (`.` `_` `-`), consecutive separators,
 *   and reserved system words.
 * - Rejects all-numeric names unless explicitly matching `allowNumericLoginId`
 *   (used so 実習生 / 特定技能 default to their 5-digit `loginId`).
 * - Canonicalizes to lowercase ASCII (`canonical`).
 */
export function normalizeLoginName(
  raw: string | null | undefined,
  options?: { allowNumericLoginId?: string | null }
): {
  loginName: string | null;
  loginNameKey: string | null;
  error?: string;
} {
  if (raw === null || raw === undefined) {
    return { loginName: null, loginNameKey: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { loginName: null, loginNameKey: null };
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return {
      loginName: null,
      loginNameKey: null,
      error: 'ログイン名に使用できない制御文字が含まれています。',
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      loginName: null,
      loginNameKey: null,
      error: 'ログイン名にスペースは使用できません。',
    };
  }
  if (
    trimmed.length < MIN_LOGIN_NAME_LENGTH ||
    trimmed.length > MAX_LOGIN_NAME_LENGTH
  ) {
    return {
      loginName: null,
      loginNameKey: null,
      error: `ログイン名は${MIN_LOGIN_NAME_LENGTH}〜${MAX_LOGIN_NAME_LENGTH}文字以内で入力してください。`,
    };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return {
      loginName: null,
      loginNameKey: null,
      error:
        'ログイン名は半角英数字（a-z, 0-9）および記号（ . _ - ）のみで入力してください。',
    };
  }
  if (!/^[a-zA-Z0-9]/.test(trimmed) || !/[a-zA-Z0-9]$/.test(trimmed)) {
    return {
      loginName: null,
      loginNameKey: null,
      error:
        'ログイン名の先頭と末尾は半角英数字にしてください（記号は使用できません）。',
    };
  }
  if (/[._-]{2,}/.test(trimmed)) {
    return {
      loginName: null,
      loginNameKey: null,
      error:
        'ログイン名に記号（ . _ - ）を連続して使用することはできません。',
    };
  }

  const canonical = trimmed.toLowerCase();
  if (RESERVED_LOGIN_NAMES.has(canonical)) {
    return {
      loginName: null,
      loginNameKey: null,
      error:
        '指定されたログイン名はシステム予約語のため使用できません。別のログイン名を入力してください。',
    };
  }

  if (/^\d+$/.test(canonical)) {
    const allowedId = (options?.allowNumericLoginId || '').trim().toLowerCase();
    if (!allowedId || canonical !== allowedId) {
      return {
        loginName: null,
        loginNameKey: null,
        error:
          '数字のみのログイン名は使用できません。半角英字を1文字以上含めてください（実習生・特定技能は社員番号と同じ値のみ初期値として設定可能です）。',
      };
    }
  }

  return {
    loginName: canonical,
    loginNameKey: normalizeLoginNameKey(canonical),
  };
}

/**
 * Formats credential info for clipboard copy when issuing/viewing initial passwords.
 */
export function formatInitialCredentialsForCopy(params: {
  loginId: string;
  loginName?: string | null;
  initialPassword?: string | null;
}): string {
  const cleanId = params.loginId.trim();
  const cleanName = (params.loginName || '').trim();
  const lines = [`ログインURL: ${PRODUCTION_LOGIN_URL}`];
  if (cleanName && cleanName.toLowerCase() !== cleanId.toLowerCase()) {
    lines.push(`ログイン名: ${cleanName}`);
    lines.push(`ログインID: ${cleanId}`);
  } else {
    lines.push(`ログインID（ログイン名）: ${cleanId}`);
  }
  lines.push(`初期パスワード: ${params.initialPassword || '（変更済）'}`);
  return lines.join('\n');
}
