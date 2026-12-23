function parseIPv4(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return parts;
}

function isPublicIPv4(parts: number[]): boolean {
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT (includes Tailscale)
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false;
  return true;
}

function parseIPv6(host: string): number[] | null {
  const raw = host.toLowerCase();
  if (!raw.includes(':')) return null;
  const [leftRaw, rightRaw] = raw.split('::');
  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const pieces = side.split(':');
    const groups: number[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (piece === '') return null;
      if (piece.includes('.')) {
        const v4 = parseIPv4(piece);
        if (!v4) return null;
        groups.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
      groups.push(parseInt(piece, 16));
    }
    return groups;
  };
  const left = parseSide(leftRaw);
  const right = rightRaw === undefined ? [] : parseSide(rightRaw);
  if (!left || !right) return null;
  if (rightRaw === undefined) {
    return left.length === 8 ? left : null;
  }
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isPublicIPv6(parts: number[]): boolean {
  if (parts.length !== 8) return false;
  const allZero = parts.every((part) => part === 0);
  if (allZero) return false; // ::
  if (parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1) return false; // ::1
  const first = parts[0];
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if (first === 0x2001 && parts[1] === 0x0db8) return false; // documentation
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
  if (parts.slice(0, 5).every((part) => part === 0) && (parts[5] === 0xffff || parts[5] === 0)) {
    const v4 = [parts[6] >> 8, parts[6] & 0xff, parts[7] >> 8, parts[7] & 0xff];
    if (parts[5] === 0xffff || !(v4[0] === 0 && v4[1] === 0 && v4[2] === 0)) {
      return isPublicIPv4(v4);
    }
  }
  // NAT64 64:ff9b::/96
  if (first === 0x0064 && parts[1] === 0xff9b && parts.slice(2, 6).every((part) => part === 0)) {
    const v4 = [parts[6] >> 8, parts[6] & 0xff, parts[7] >> 8, parts[7] & 0xff];
    return isPublicIPv4(v4);
  }
  // 6to4 2002::/16 embeds an IPv4 address in groups 1 and 2
  if (first === 0x2002) {
    const v4 = [parts[1] >> 8, parts[1] & 0xff, parts[2] >> 8, parts[2] & 0xff];
    return isPublicIPv4(v4);
  }
  return true;
}

/** True when the literal address is a globally routable IP (not private, loopback, link-local, CGNAT, etc.). */
export function isPublicIpAddress(address: string): boolean {
  let value = address.trim().toLowerCase();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  const v4 = parseIPv4(value);
  if (v4) return isPublicIPv4(v4);
  const v6 = parseIPv6(value);
  if (v6) return isPublicIPv6(v6);
  return false;
}

export function isAllowedSourceUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  let host = url.hostname.toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  host = host.replace(/\.+$/, '');
  if (!host) return false;
  if (host.includes(':')) return isPublicIpAddress(host);
  if (parseIPv4(host)) return isPublicIpAddress(host);
  if (host === 'localhost' || host.endsWith('.localhost')) return false;
  // Hostnames that are not literal IPs are resolved and checked in the worker before download.
  return true;
}
