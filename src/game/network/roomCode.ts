const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Normalizes user-entered room codes (`"wt-4829"`, `"4829"`, `"WT4829"`) into a 4-char uppercase key (`"4829"`).
 */
export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const stripped = cleaned.startsWith('WT') && cleaned.length >= 6 ? cleaned.slice(2) : cleaned;
  return stripped.slice(0, 6);
}

/**
 * Formats a normalized room key as a 6-character human-friendly room badge (`"WT-4829"`).
 */
export function formatRoomCode(raw: string): string {
  const key = normalizeRoomCode(raw);
  return key ? `WT-${key}` : 'WT-----';
}

export function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export function peerIdFromRoomCode(raw: string): string {
  const key = normalizeRoomCode(raw);
  return `windtank-p2p-v1-${key.toLowerCase()}`;
}

export const ROOM_CODE_LENGTH = 4;

/**
 * Parses a pasted string (raw `"4829"`, formatted `"WT-4829"`, or full invite URL
 * `"https://windhub.vercel.app/entertainment/windtank?room=4829"`) into a clean 4-char room code.
 */
export function parsePastedRoomCode(rawClipboard: string): string {
  if (!rawClipboard) return '';
  const trimmed = rawClipboard.trim();
  const urlMatch = trimmed.match(/[?&]room=([A-Za-z0-9-]{2,12})/i);
  if (urlMatch?.[1]) {
    return normalizeRoomCode(urlMatch[1]).slice(0, ROOM_CODE_LENGTH);
  }
  const wtMatch = trimmed.match(/\bWT[-_\s]*([A-Za-z0-9]{4})\b/i);
  if (wtMatch?.[1]) {
    return normalizeRoomCode(wtMatch[1]).slice(0, ROOM_CODE_LENGTH);
  }
  return normalizeRoomCode(trimmed).slice(0, ROOM_CODE_LENGTH);
}

/**
 * Appends a single alphanumeric key press to the virtual keyboard buffer (`max 4` slots),
 * while gracefully handling players who type the literal `"W"`, `"T"` prefix before the 4-char code
 * (e.g. typing `W` -> `T` -> `4` -> `8` -> `2` -> `9` rolls `"WT4829"` cleanly into `"4829"`).
 */
export function appendRoomCodeKey(
  currentCode: string,
  rawKey: string,
  rawHistory = currentCode,
): { code: string; history: string } {
  const ch = rawKey.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
  if (!ch) {
    return {
      code: normalizeRoomCode(currentCode).slice(0, ROOM_CODE_LENGTH),
      history: rawHistory,
    };
  }

  const cleanCurrent = currentCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
  const nextHistory = (rawHistory.toUpperCase().replace(/[^A-Z0-9]/g, '') + ch).slice(0, 6);

  // If the user typed W, T, and 3-4 more characters (e.g. W-T-4-8-2 or W-T-4-8-2-9), strip the WT prefix!
  if (nextHistory.startsWith('WT') && nextHistory.length > ROOM_CODE_LENGTH) {
    const stripped = nextHistory.slice(2, 2 + ROOM_CODE_LENGTH);
    return { code: stripped, history: nextHistory };
  }

  if (cleanCurrent.length >= ROOM_CODE_LENGTH) {
    return { code: cleanCurrent, history: cleanCurrent };
  }

  const nextCode = (cleanCurrent + ch).slice(0, ROOM_CODE_LENGTH);
  return { code: nextCode, history: nextCode };
}

export function extractRoomCodeFromSearch(search: string): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
    const raw = params.get('room');
    if (!raw) return null;
    const norm = normalizeRoomCode(raw);
    return norm.length >= 4 ? norm : null;
  } catch {
    return null;
  }
}
