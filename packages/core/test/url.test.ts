import { describe, expect, it } from 'vitest';
import { isAllowedSourceUrl } from '../src/domain/url';

describe('isAllowedSourceUrl', () => {
  it('allows public http(s) URLs', () => {
    expect(isAllowedSourceUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isAllowedSourceUrl('http://example.com/video.mp4')).toBe(true);
  });
  it('rejects non-http schemes and malformed URLs', () => {
    expect(isAllowedSourceUrl('ftp://example.com/x')).toBe(false);
    expect(isAllowedSourceUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedSourceUrl('not a url')).toBe(false);
    expect(isAllowedSourceUrl('')).toBe(false);
  });
  it('rejects localhost and private or link-local addresses', () => {
    expect(isAllowedSourceUrl('http://localhost:8080/x')).toBe(false);
    expect(isAllowedSourceUrl('http://foo.localhost/x')).toBe(false);
    expect(isAllowedSourceUrl('http://127.0.0.1/x')).toBe(false);
    expect(isAllowedSourceUrl('http://10.0.0.5/x')).toBe(false);
    expect(isAllowedSourceUrl('http://172.16.0.1/x')).toBe(false);
    expect(isAllowedSourceUrl('http://172.31.255.255/x')).toBe(false);
    expect(isAllowedSourceUrl('http://192.168.1.5/x')).toBe(false);
    expect(isAllowedSourceUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedSourceUrl('http://0.0.0.0/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[::1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[fc00::1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[fd12:3456::1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[fe80::1]/x')).toBe(false);
  });
  it('rejects trailing-dot localhost, IPv4-mapped IPv6 and non-global ranges', () => {
    expect(isAllowedSourceUrl('http://localhost.:3100/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[::ffff:127.0.0.1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[::ffff:7f00:1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[::ffff:192.168.1.5]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://100.64.0.1/x')).toBe(false);
    expect(isAllowedSourceUrl('http://100.119.72.103/x')).toBe(false);
    expect(isAllowedSourceUrl('http://198.18.0.1/x')).toBe(false);
    expect(isAllowedSourceUrl('http://[64:ff9b::7f00:1]/x')).toBe(false);
    expect(isAllowedSourceUrl('http://224.0.0.1/x')).toBe(false);
  });

  it('allows public IPs and dotted hosts that merely start with private prefixes', () => {
    expect(isAllowedSourceUrl('http://8.8.8.8/x')).toBe(true);
    expect(isAllowedSourceUrl('https://172.15.0.1/x')).toBe(true);
    expect(isAllowedSourceUrl('https://192.168.1.1.example.com/x')).toBe(true);
  });
});
