import { createHash, timingSafeEqual } from 'node:crypto';

export const EDITABLE_ENV = {
  DEEPSEEK_API_KEY: {
    secret: true,
    validate: (v) => v === '' || (/^\S{1,300}$/.test(v) && 'Use a single-line API key without spaces'),
  },
  TOKENHARBOR_API_KEYS: {
    secret: true,
    validate: (v) => /^[A-Za-z0-9_\-,.:+/= ]{0,8000}$/.test(v) || 'Use comma-separated API keys',
  },
  TOKENHARBOR_BASE_URL: {
    validate: (v) => httpUrl(v, true) || 'Must be an http(s) URL',
  },
  TOKENHARBOR_MODEL: {
    validate: (v) => /^[A-Za-z0-9._:\/-]{1,150}$/.test(v) || 'Invalid model name',
  },
  TOKENROUTER_API_KEYS: {
    secret: true,
    validate: (v) => /^[A-Za-z0-9_\-,.:+/= ]{0,8000}$/.test(v) || 'Use comma-separated API keys',
  },
  TOKENROUTER_BASE_URL: {
    validate: (v) => httpUrl(v, true) || 'Must be an http(s) URL',
  },
  TOKENROUTER_MODEL: {
    validate: (v) => /^[A-Za-z0-9._:\/-]{1,150}$/.test(v) || 'Invalid model name',
  },
  VOICE_REFERENCE: {
    validate: (v) => /^\/[A-Za-z0-9_./-]{1,200}$/.test(v) || 'Must be an absolute path',
  },
  VOICE_REFERENCE_HI: {
    validate: (v) => /^\/[A-Za-z0-9_./-]{1,200}$/.test(v) || 'Must be an absolute path',
  },
  ANTIGRAVITY_CLI: {
    validate: (v) => v === '' || /^[A-Za-z0-9_./-]{1,200}$/.test(v) || 'Invalid CLI path',
  },
  ANTIGRAVITY_MODEL: {
    validate: (v) => v === '' || /^[A-Za-z0-9._:-]{1,100}$/.test(v) || 'Invalid model name',
  },
  DEEPSEEK_BASE_URL: {
    validate: (v) => httpUrl(v, true) || 'Must be an http(s) URL',
  },
  DEEPSEEK_MODEL: {
    validate: (v) => /^[A-Za-z0-9._:\/-]{1,100}$/.test(v) || 'Invalid model name',
  },
  WHISPER_MODEL: {
    validate: (v) => /^[A-Za-z0-9._-]{1,50}$/.test(v) || 'Invalid Whisper model',
  },
  SHORT_CLIP_COUNT: {
    validate: (v) => intInRange(v, 1, 5) || 'Must be an integer between 1 and 5',
  },
  WORKER_POLL_MS: {
    validate: (v) => intInRange(v, 100, 60000) || 'Must be an integer between 100 and 60000',
  },
  MAX_UPLOAD_MB: {
    validate: (v) => numberInRange(v, 1, 100000) || 'Must be a number between 1 and 100000',
  },
  APP_BASE_URL: {
    validate: (v) => httpUrl(v, false) || 'Must be an http(s) URL',
  },
  COOKIE_SECURE: {
    validate: (v) => v === 'true' || v === 'false' || 'Must be true or false',
  },
  APP_PASSWORD_HASH: {
    secret: true,
    validate: (v) => /^scrypt[:$][A-Za-z0-9+/=]+[:$][A-Za-z0-9+/=]+$/.test(v) || 'Invalid password hash',
  },
  SESSION_SECRET: {
    secret: true,
    validate: (v) => (v.length >= 32 && !/\s/.test(v)) || 'Must be at least 32 characters without spaces',
  },
};

function httpUrl(value, allowEmpty) {
  if (allowEmpty && value === '') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
function intInRange(value, min, max) {
  if (!/^-?\d+$/.test(value)) return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max;
}
function numberInRange(value, min, max) {
  if (value === '') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

export function tokenMatches(header, expected) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const a = createHash('sha256').update(header.slice(7)).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function parseEnvValues(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

export function maskEnvValues(values) {
  const result = {};
  for (const [key, definition] of Object.entries(EDITABLE_ENV)) {
    const value = values[key] ?? '';
    if (definition.secret) {
      result[key] = { secret: true, configured: value.length > 0, hint: value.length >= 4 ? value.slice(-4) : '' };
    } else {
      result[key] = { secret: false, value };
    }
  }
  return result;
}

export function validateChanges(changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error('invalid_changes');
  const clean = {};
  for (const [key, value] of Object.entries(changes)) {
    const definition = EDITABLE_ENV[key];
    if (!definition) throw new Error(`env_key_not_allowed:${key}`);
    if (typeof value !== 'string') throw new Error(`invalid_value:${key}`);
    if (/[\r\n\0]/.test(value)) throw new Error(`invalid_value:${key}`);
    const check = definition.validate(value);
    if (check !== true) throw new Error(`invalid_value:${key}: ${check}`);
    clean[key] = value;
  }
  return clean;
}

export function updateEnvText(text, changes) {
  const clean = validateChanges(changes);
  const keys = Object.keys(clean);
  if (keys.length === 0) return text.endsWith('\n') ? text : `${text}\n`;
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const seen = new Set();
  const out = lines.map((line) => {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
    if (match && Object.prototype.hasOwnProperty.call(clean, match[1])) {
      seen.add(match[1]);
      return `${match[1]}=${clean[match[1]]}`;
    }
    return line;
  });
  for (const key of keys) {
    if (!seen.has(key)) out.push(`${key}=${clean[key]}`);
  }
  return `${out.join('\n')}\n`;
}

/** Decode Docker's 8-byte multiplexed log frames (falls back to raw text for TTY containers). */
export function demuxDockerLogs(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  const parts = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const size = buffer.readUInt32BE(offset + 4);
    if (size > buffer.length - offset - 8) break;
    parts.push(buffer.subarray(offset + 8, offset + 8 + size).toString('utf8'));
    offset += 8 + size;
  }
  if (parts.length === 0) return buffer.toString('utf8');
  return parts.join('');
}
