import {
  createMediaSchema,
  productMediaUrlSchema,
  updateMediaSchema,
  uploadMediaFieldsSchema,
} from './productMedia.schema';

const HASH = 'a'.repeat(64);

describe('productMediaUrlSchema (design D7)', () => {
  it.each([
    'https://cdn.example.com/photo.jpg',
    'http://example.com/a.gif',
    `/media/${HASH}.jpg`,
    `/media/${HASH}.png`,
    `/media/${HASH}.webp`,
    `/media/${HASH}.gif`,
  ])('accepts %s', (url) => {
    expect(productMediaUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    'not a url',
    '/media/photo.jpg',
    `/media/${HASH}.svg`,
    `/media/${'A'.repeat(64)}.jpg`,
    `/media/${HASH}.jpg/../../admin`,
    `/other/${HASH}.jpg`,
    `//evil.example/media/${HASH}.jpg`,
    'javascript:alert(1)',
    'ftp://example.com/a.jpg',
  ])('rejects %s', (url) => {
    expect(productMediaUrlSchema.safeParse(url).success).toBe(false);
  });

  it('is what both the create and the update schemas use for url', () => {
    expect(createMediaSchema.safeParse({ url: `/media/${HASH}.gif`, mediaType: 'CATALOG_GIF' }).success).toBe(true);
    expect(updateMediaSchema.safeParse({ url: `/media/${HASH}.gif` }).success).toBe(true);
    expect(updateMediaSchema.safeParse({ url: '/media/x.gif' }).success).toBe(false);
  });
});

describe('uploadMediaFieldsSchema', () => {
  it('parses the multipart text fields, coercing displayOrder', () => {
    expect(uploadMediaFieldsSchema.parse({ mediaType: 'CAROUSEL_PHOTO', displayOrder: '3' })).toEqual({
      mediaType: 'CAROUSEL_PHOTO',
      displayOrder: 3,
    });
  });

  it('defaults displayOrder to 1', () => {
    expect(uploadMediaFieldsSchema.parse({ mediaType: 'CATALOG_PHOTO' }).displayOrder).toBe(1);
  });

  it.each([
    [{ mediaType: 'VIDEO', displayOrder: '1' }],
    [{ mediaType: 'CATALOG_PHOTO', displayOrder: '0' }],
    [{ mediaType: 'CATALOG_PHOTO', displayOrder: 'abc' }],
    [{ displayOrder: '1' }],
  ])('rejects %j', (fields) => {
    expect(uploadMediaFieldsSchema.safeParse(fields).success).toBe(false);
  });
});
