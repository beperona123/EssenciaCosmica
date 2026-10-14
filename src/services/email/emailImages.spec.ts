import {
  EMAIL_IMAGES,
  emailImageAttachments,
  emailImageVars,
  arePublicEmailImagesReachable,
  __resetReachabilityCache,
} from './emailImages';

const originalFetch = global.fetch;
const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('emailImages (transactional-email-presentation "Email images are delivered reliably")', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://essencia.example/';
    __resetReachabilityCache();
    global.fetch = jest.fn();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it('url mode points every image at the public app URL', () => {
    const vars = emailImageVars('url');
    expect(Object.keys(vars).sort()).toEqual(EMAIL_IMAGES.map((image) => `${image.key}Src`).sort());
    for (const image of EMAIL_IMAGES) {
      expect(vars[`${image.key}Src`]).toBe(`https://essencia.example/images/${image.file}`);
    }
  });

  it('cid mode references inline attachments that carry the real PNG bytes', () => {
    const vars = emailImageVars('cid');
    const attachments = emailImageAttachments();
    expect(attachments).toHaveLength(EMAIL_IMAGES.length);
    for (const image of EMAIL_IMAGES) {
      const src = vars[`${image.key}Src`];
      expect(src).toMatch(/^cid:/);
      const attachment = attachments.find((a) => `cid:${a.cid}` === src);
      expect(attachment).toBeDefined();
      expect(attachment!.filename).toBe(image.file);
      expect(attachment!.contentType).toBe('image/png');
      expect(attachment!.content.subarray(0, 4).equals(PNG_MAGIC)).toBe(true);
    }
  });

  describe('arePublicEmailImagesReachable', () => {
    const imageResponse = { ok: true, headers: { get: () => 'image/png' } };

    it('is true when every image URL answers with an image', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(imageResponse);
      await expect(arePublicEmailImagesReachable()).resolves.toBe(true);
      const urls = (global.fetch as jest.Mock).mock.calls.map(([url]) => url);
      expect(urls.sort()).toEqual(EMAIL_IMAGES.map((i) => `https://essencia.example/images/${i.file}`).sort());
      expect((global.fetch as jest.Mock).mock.calls[0][1]).toEqual(expect.objectContaining({ method: 'HEAD' }));
    });

    it('is false when an image answers non-ok', async () => {
      (global.fetch as jest.Mock)
        .mockResolvedValue(imageResponse)
        .mockResolvedValueOnce({ ok: false, headers: { get: () => 'text/html' } });
      await expect(arePublicEmailImagesReachable()).resolves.toBe(false);
    });

    it('is false when an image URL answers with something that is not an image (e.g. a tunnel warning page)', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, headers: { get: () => 'text/html; charset=utf-8' } });
      await expect(arePublicEmailImagesReachable()).resolves.toBe(false);
    });

    it('is false when the request fails', async () => {
      (global.fetch as jest.Mock).mockRejectedValue(new TypeError('fetch failed'));
      await expect(arePublicEmailImagesReachable()).resolves.toBe(false);
    });

    it('caches the answer so every email does not re-probe', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(imageResponse);
      await arePublicEmailImagesReachable();
      await arePublicEmailImagesReachable();
      expect(global.fetch).toHaveBeenCalledTimes(EMAIL_IMAGES.length);
    });
  });
});
