import { describe, expect, it } from 'vitest';
import { demuxDockerLogs, maskEnvValues, parseEnvValues, tokenMatches, updateEnvText, validateChanges } from '../src/lib.mjs';

describe('env helpers', () => {
  it('updates existing keys, appends new ones and preserves comments and unknown keys', () => {
    const text = '# comment\nDEEPSEEK_MODEL=deepseek-chat\nKEEP_ME=yes\n';
    const out = updateEnvText(text, { DEEPSEEK_MODEL: 'deepseek-reasoner', WORKER_POLL_MS: '5000' });
    expect(out).toContain('# comment');
    expect(out).toContain('DEEPSEEK_MODEL=deepseek-reasoner');
    expect(out).toContain('KEEP_ME=yes');
    expect(out).toContain('WORKER_POLL_MS=5000');
    expect(out.endsWith('\n')).toBe(true);
  });

  it('rejects keys outside the allowlist and dangerous values', () => {
    expect(() => updateEnvText('', { HOST_DATA_DIR: '/x' })).toThrow(/env_key_not_allowed/);
    expect(() => updateEnvText('', { DEEPSEEK_MODEL: 'a\nb' })).toThrow(/invalid_value/);
    expect(() => updateEnvText('', { WORKER_POLL_MS: '10' })).toThrow(/invalid_value/);
    expect(() => updateEnvText('', { APP_BASE_URL: 'not-a-url' })).toThrow(/invalid_value/);
    expect(() => updateEnvText('', { SESSION_SECRET: 'short' })).toThrow(/invalid_value/);
  });

  it('parses quoted values and masks secrets', () => {
    const values = parseEnvValues("APP_PASSWORD_HASH='scrypt:abc:def'\nDEEPSEEK_MODEL=deepseek-chat\nDEEPSEEK_API_KEY=sk-test-1234\n");
    expect(values.APP_PASSWORD_HASH).toBe('scrypt:abc:def');
    const masked = maskEnvValues(values);
    expect(masked.DEEPSEEK_API_KEY).toEqual({ secret: true, configured: true, hint: '1234' });
    expect(masked.DEEPSEEK_MODEL).toEqual({ secret: false, value: 'deepseek-chat' });
    expect(JSON.stringify(masked)).not.toContain('sk-test-1234');
  });

  it('validates password hashes and secrets', () => {
    expect(validateChanges({ APP_PASSWORD_HASH: 'scrypt:c2FsdA==:aGFzaA==' }).APP_PASSWORD_HASH).toContain('scrypt:');
    expect(() => validateChanges({ APP_PASSWORD_HASH: 'plain-text' })).toThrow(/invalid_value/);
    expect(validateChanges({ DEEPSEEK_API_KEY: '' }).DEEPSEEK_API_KEY).toBe('');
  });
});

describe('tokenMatches', () => {
  it('accepts the right bearer token and rejects others', () => {
    expect(tokenMatches('Bearer abc123', 'abc123')).toBe(true);
    expect(tokenMatches('Bearer abc124', 'abc123')).toBe(false);
    expect(tokenMatches('abc123', 'abc123')).toBe(false);
    expect(tokenMatches(undefined, 'abc123')).toBe(false);
  });
});

describe('demuxDockerLogs', () => {
  it('concatenates multiplexed stdout and stderr frames', () => {
    const frame = (text) => {
      const payload = Buffer.from(text);
      const header = Buffer.alloc(8);
      header[0] = 1;
      header.writeUInt32BE(payload.length, 4);
      return Buffer.concat([header, payload]);
    };
    const buffer = Buffer.concat([frame('hello\n'), frame('world\n')]);
    expect(demuxDockerLogs(buffer)).toBe('hello\nworld\n');
  });
  it('falls back to raw text for non-multiplexed output', () => {
    expect(demuxDockerLogs(Buffer.from('plain log'))).toBe('plain log');
  });
});
