import { publicAppUrl } from '@/lib/env';
import { EMAIL_IMAGE_DATA } from './templates/compiled/email-images';
import { EMAIL_IMAGES } from './emailImageFiles';

export { EMAIL_IMAGES };

type EmailImageKey = (typeof EMAIL_IMAGES)[number]['key'];
export type EmailImageVars = Record<`${EmailImageKey}Src`, string>;

/** `url`: absolute public URLs (HTTP API sends). `cid`: inline attachments (SMTP sends). */
export type EmailImageMode = 'url' | 'cid';

export interface InlineImageAttachment {
  filename: string;
  content: Buffer;
  cid: string;
  contentType: 'image/png';
}

const cidOf = (key: EmailImageKey): string => `${key}@essenciacosmica`;
const urlOf = (file: string): string => `${publicAppUrl()}/images/${file}`;

export function emailImageVars(mode: EmailImageMode): EmailImageVars {
  const entries = EMAIL_IMAGES.map(({ key, file }) => [`${key}Src`, mode === 'cid' ? `cid:${cidOf(key)}` : urlOf(file)]);
  return Object.fromEntries(entries) as EmailImageVars;
}

export function emailImageAttachments(): InlineImageAttachment[] {
  return EMAIL_IMAGES.map(({ key, file }) => ({
    filename: file,
    content: Buffer.from(EMAIL_IMAGE_DATA[file], 'base64'),
    cid: cidOf(key),
    contentType: 'image/png',
  }));
}

const REACHABILITY_TTL_MS = 5 * 60 * 1000;
const PROBE_TIMEOUT_MS = 3000;
let reachability: { value: boolean; expiresAt: number } | null = null;

/** Test hook: forget the cached probe result. */
export function __resetReachabilityCache(): void {
  reachability = null;
}

async function answersWithImage(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/');
  } catch {
    // A network failure or timeout is the answer itself: the images can't be fetched.
    return false;
  }
}

/**
 * Whether a recipient's mail client could load the public image URLs right now — a
 * tunnel's warning page or a missing deploy asset answers non-image. Cached for a few
 * minutes so every email doesn't re-probe.
 */
export async function arePublicEmailImagesReachable(): Promise<boolean> {
  if (reachability && reachability.expiresAt > Date.now()) return reachability.value;
  const results = await Promise.all(EMAIL_IMAGES.map(({ file }) => answersWithImage(urlOf(file))));
  const value = results.every(Boolean);
  reachability = { value, expiresAt: Date.now() + REACHABILITY_TTL_MS };
  return value;
}
