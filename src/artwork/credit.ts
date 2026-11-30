export interface ArtworkCredit { label: string; url?: string; license?: string; licenseUrl?: string }

function httpsLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Optional attribution may be absent on an older server. */ }
}

export function readArtworkCredit(header: string | null): ArtworkCredit | undefined {
  if (!header || header.length > 4096) return;
  try {
    const value = JSON.parse(decodeURIComponent(header));
    if (typeof value?.label !== 'string' || !value.label.trim() || value.label.length > 650) return;
    return { label: value.label.trim(), url: httpsLink(value.url),
      license: typeof value.license === 'string' ? value.license.slice(0, 200) : undefined,
      licenseUrl: httpsLink(value.licenseUrl) };
  } catch { return; }
}
