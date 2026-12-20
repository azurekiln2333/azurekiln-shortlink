import type { Request } from 'express';

export function requestScheme(req: Request): 'http' | 'https' {
  const forwarded = req.get('x-forwarded-proto');
  if (forwarded) {
    const first = forwarded.split(',')[0].trim().toLowerCase();
    if (first === 'https' || first === 'http') {
      return first;
    }
  }
  return req.secure ? 'https' : 'http';
}

export function requestHost(req: Request): string {
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (host !== '' && /^[A-Za-z0-9.-]+(?::[0-9]{1,5})?$/.test(host)) {
    return host;
  }
  return 'localhost';
}

export function publicBaseUrl(req: Request): string {
  return `${requestScheme(req)}://${requestHost(req)}`;
}

export function publicUrl(req: Request, pathPart = ''): string {
  const base = publicBaseUrl(req).replace(/\/+$/, '');
  const cleanPath = pathPart.replace(/^\/+/, '');
  return cleanPath ? `${base}/${cleanPath}` : base;
}

/**
 * Generates clean short link URLs (https://host/<alias>).
 * Legacy /link.php?id=<alias> remains supported at runtime for all historical links.
 */
export function shortLinkUrl(req: Request, alias: string): string {
  return publicUrl(req, encodeURIComponent(alias));
}

export function legacyShortLinkUrl(req: Request, alias: string): string {
  return publicUrl(req, `link.php?id=${encodeURIComponent(alias)}`);
}

export function statsUrl(req: Request, alias: string): string {
  return publicUrl(req, `stats/${encodeURIComponent(alias)}`);
}
