import { ExternalServiceError, InfrastructureError } from '@/lib/errors';
import { objectBodySchema, signedUrlSchema } from './s3.schema';

const mockSend = jest.fn();
const mockGetSignedUrl = jest.fn();

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn().mockImplementation(() => ({ send: mockSend })),
  PutObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'PutObjectCommand', input })),
  GetObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'GetObjectCommand', input })),
  DeleteObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'DeleteObjectCommand', input })),
}));

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

import { S3Service } from './s3.service';

const ENV = { ...process.env };

describe('S3Service', () => {
  beforeEach(() => {
    process.env.APP_ENV = 'test';
    process.env.S3_BUCKET = 'test-bucket';
    process.env.S3_REGION = 'us-east-1';
    process.env.R2_ACCESS_KEY_ID = 'R2KEYEXAMPLE';
    process.env.R2_SECRET_ACCESS_KEY = 'secret-example';
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.S3_ENDPOINT;
    delete process.env.R2_TOKEN;
    mockSend.mockReset();
    mockGetSignedUrl.mockReset();
  });

  afterAll(() => {
    process.env = ENV;
  });

  describe('S3_ENDPOINT (S3-compatible store: local RustFS in dev, Cloudflare R2 in staging/production)', () => {
    const { S3Client } = jest.requireMock('@aws-sdk/client-s3') as { S3Client: jest.Mock };

    beforeEach(() => {
      S3Client.mockClear();
      mockSend.mockResolvedValue({});
    });

    it.each([
      ['dev', 'http://localhost:9000', 'us-east-1'],
      ['staging', 'https://acc123.r2.cloudflarestorage.com', 'auto'],
      ['production', 'https://acc123.r2.cloudflarestorage.com', 'auto'],
    ])('targets the endpoint with path-style addressing when the tier is %s', async (tier, endpoint, region) => {
      process.env.APP_ENV = tier;
      process.env.S3_REGION = region;
      process.env.S3_ENDPOINT = endpoint;

      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

      expect(S3Client).toHaveBeenCalledWith(
        expect.objectContaining({
          region,
          endpoint,
          forcePathStyle: true,
          credentials: { accessKeyId: 'R2KEYEXAMPLE', secretAccessKey: 'secret-example' },
        }),
      );
    });

    it('ignores the endpoint when the tier is test', async () => {
      process.env.APP_ENV = 'test';
      process.env.S3_ENDPOINT = 'http://localhost:9000';

      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

      const [options] = S3Client.mock.calls[0];
      expect(options.endpoint).toBeUndefined();
      expect(options.forcePathStyle).toBeUndefined();
    });

    it('uses default S3 addressing when no endpoint is configured', async () => {
      process.env.APP_ENV = 'dev';
      delete process.env.S3_ENDPOINT;

      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

      expect(S3Client.mock.calls[0][0].endpoint).toBeUndefined();
    });
  });

  it('throws InfrastructureError when S3_BUCKET is unset', async () => {
    delete process.env.S3_BUCKET;
    await expect(S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml')).rejects.toThrow(
      InfrastructureError,
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('throws InfrastructureError when R2 credentials are unset', async () => {
    delete process.env.R2_ACCESS_KEY_ID;
    await expect(S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml')).rejects.toThrow(
      InfrastructureError,
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('putObject sends bucket/key/body/contentType', async () => {
    mockSend.mockResolvedValue({});

    await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

    expect(mockSend).toHaveBeenCalledTimes(1);
    const [command] = mockSend.mock.calls[0];
    expect(command.commandName).toBe('PutObjectCommand');
    expect(command.input).toEqual({
      Bucket: 'test-bucket',
      Key: 'nfe/abc.xml',
      Body: Buffer.from('<xml/>'),
      ContentType: 'application/xml',
    });
  });

  it('putObject passes Metadata when provided and getObjectWithMetadata returns normalized metadata', async () => {
    mockSend.mockResolvedValueOnce({});

    await S3Service.putObject('nfe/abc.xml', Buffer.from('cipher'), 'application/xml', {
      metadata: { 'key-version': 'v2' },
    });

    const [putCmd] = mockSend.mock.calls[0];
    expect(putCmd.input).toEqual({
      Bucket: 'test-bucket',
      Key: 'nfe/abc.xml',
      Body: Buffer.from('cipher'),
      ContentType: 'application/xml',
      Metadata: { 'key-version': 'v2' },
    });

    mockSend.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array([9, 8, 7]) },
      Metadata: { 'Key-Version': 'v2' },
    });

    const fetched = await S3Service.getObjectWithMetadata('nfe/abc.xml');
    expect(fetched.body).toEqual(Buffer.from([9, 8, 7]));
    expect(fetched.metadata).toEqual({ 'key-version': 'v2' });
  });

  it('getSignedUrl returns a presigned URL honoring the given TTL', async () => {
    mockGetSignedUrl.mockResolvedValue('https://signed.example/nfe/abc.pdf?sig=1');

    const url = await S3Service.getSignedUrl('nfe/abc.pdf', 600);

    expect(url).toBe('https://signed.example/nfe/abc.pdf?sig=1');
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
    const [, command, options] = mockGetSignedUrl.mock.calls[0];
    expect(command.commandName).toBe('GetObjectCommand');
    expect(command.input).toEqual({ Bucket: 'test-bucket', Key: 'nfe/abc.pdf' });
    expect(options).toEqual({ expiresIn: 600 });
  });

  it('getSignedUrl defaults the TTL when none is given', async () => {
    mockGetSignedUrl.mockResolvedValue('https://signed.example/nfe/abc.pdf');

    await S3Service.getSignedUrl('nfe/abc.pdf');

    const [, , options] = mockGetSignedUrl.mock.calls[0];
    expect(options.expiresIn).toBeGreaterThan(0);
  });

  it('getObject fetches and returns the object body as a Buffer', async () => {
    mockSend.mockResolvedValue({
      Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
    });

    const result = await S3Service.getObject('nfe/abc.xml');

    expect(result).toEqual(Buffer.from([1, 2, 3]));
    const [command] = mockSend.mock.calls[0];
    expect(command.commandName).toBe('GetObjectCommand');
    expect(command.input).toEqual({ Bucket: 'test-bucket', Key: 'nfe/abc.xml' });
  });

  describe('deleteObject (fix-staging-journey-real-providers D4: staging cleanup)', () => {
    it('sends a delete for the bucket and key', async () => {
      mockSend.mockResolvedValue({});
      await S3Service.deleteObject('nfe/abc.xml');
      expect(mockSend).toHaveBeenCalledTimes(1);
      const [command] = mockSend.mock.calls[0];
      expect(command.commandName).toBe('DeleteObjectCommand');
      expect(command.input).toEqual({ Bucket: 'test-bucket', Key: 'nfe/abc.xml' });
    });

    it('wraps a failed delete in ExternalServiceError', async () => {
      mockSend.mockRejectedValue(new Error('network down'));
      await expect(S3Service.deleteObject('nfe/abc.xml')).rejects.toBeInstanceOf(ExternalServiceError);
    });

    it('removes the object from the in-memory store under MOCK_S3, with no network call', async () => {
      process.env.MOCK_S3 = '1';
      try {
        await S3Service.putObject('nfe/gone.xml', Buffer.from('<a/>'), 'application/xml');
        await S3Service.deleteObject('nfe/gone.xml');
        const { metadata } = await S3Service.getObjectWithMetadata('nfe/gone.xml');
        expect(metadata).toEqual({});
        expect((await S3Service.getObject('nfe/gone.xml')).toString()).toBe('mock-object-body');
        expect(mockSend).not.toHaveBeenCalled();
      } finally {
        delete process.env.MOCK_S3;
      }
    });
  });

  it('throws ExternalServiceError-like failure when the network call fails', async () => {
    mockSend.mockRejectedValue(new Error('network down'));

    await expect(S3Service.putObject('nfe/abc.xml', Buffer.from('x'), 'application/xml')).rejects.toThrow();
  });

  describe('response contract (environment-tiers D5)', () => {
    it('a getObject result without a Body fails loudly as ExternalServiceError', async () => {
      mockSend.mockResolvedValue({});
      await expect(S3Service.getObject('nfe/abc.xml')).rejects.toThrow(ExternalServiceError);
    });

    it('a presigned value that is not a URL fails loudly', async () => {
      mockGetSignedUrl.mockResolvedValue('not a url');
      await expect(S3Service.getSignedUrl('nfe/abc.pdf')).rejects.toThrow(ExternalServiceError);
    });

    it('every mock path satisfies the contract', async () => {
      process.env.MOCK_S3 = '1';
      try {
        expect(objectBodySchema.safeParse(await S3Service.getObject('nfe/abc.xml')).success).toBe(true);
        expect(signedUrlSchema.safeParse(await S3Service.getSignedUrl('nfe/abc.pdf')).success).toBe(true);
        expect(mockSend).not.toHaveBeenCalled();
      } finally {
        delete process.env.MOCK_S3;
      }
    });
  });

  describe('putMediaObject (product-media-cdn D1, D5)', () => {
    const KEY = `media/${'a'.repeat(64)}.gif`;

    beforeEach(() => {
      process.env.S3_MEDIA_BUCKET = 'media-bucket';
      mockSend.mockResolvedValue({});
    });

    afterEach(() => {
      delete process.env.S3_MEDIA_BUCKET;
      delete process.env.MOCK_S3;
    });

    it('writes to the media bucket with SSE-S3 and the immutable header when S3_ENDPOINT is unset', async () => {
      delete process.env.S3_ENDPOINT;
      await S3Service.putMediaObject(KEY, Buffer.from('GIF89a'), 'image/gif');

      expect(mockSend).toHaveBeenCalledTimes(1);
      const [command] = mockSend.mock.calls[0];
      expect(command.commandName).toBe('PutObjectCommand');
      expect(command.input).toEqual({
        Bucket: 'media-bucket',
        Key: KEY,
        Body: Buffer.from('GIF89a'),
        ContentType: 'image/gif',
        CacheControl: 'public, max-age=31536000, immutable',
        ServerSideEncryption: 'AES256',
      });
    });

    it('omits the ServerSideEncryption header when S3_ENDPOINT is set (R2 / S3-compatible store)', async () => {
      process.env.APP_ENV = 'production';
      process.env.S3_REGION = 'auto';
      process.env.S3_ENDPOINT = 'https://acc123.r2.cloudflarestorage.com';

      await S3Service.putMediaObject(KEY, Buffer.from('GIF89a'), 'image/gif');

      expect(mockSend).toHaveBeenCalledTimes(1);
      const [command] = mockSend.mock.calls[0];
      expect(command.commandName).toBe('PutObjectCommand');
      expect(command.input).toEqual({
        Bucket: 'media-bucket',
        Key: KEY,
        Body: Buffer.from('GIF89a'),
        ContentType: 'image/gif',
        CacheControl: 'public, max-age=31536000, immutable',
      });
      expect(command.input.ServerSideEncryption).toBeUndefined();
    });

    it('fails closed with InfrastructureError when S3_MEDIA_BUCKET is unset, mocked or not', async () => {
      delete process.env.S3_MEDIA_BUCKET;
      await expect(S3Service.putMediaObject(KEY, Buffer.from('x'), 'image/gif')).rejects.toThrow(InfrastructureError);
      process.env.MOCK_S3 = '1';
      await expect(S3Service.putMediaObject(KEY, Buffer.from('x'), 'image/gif')).rejects.toThrow(InfrastructureError);
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('skips the network call under MOCK_S3', async () => {
      process.env.MOCK_S3 = '1';
      await S3Service.putMediaObject(KEY, Buffer.from('x'), 'image/gif');
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('wraps a failed write in ExternalServiceError', async () => {
      mockSend.mockRejectedValue(new Error('network down'));
      await expect(S3Service.putMediaObject(KEY, Buffer.from('x'), 'image/gif')).rejects.toThrow(ExternalServiceError);
    });
  });

  describe('MOCK_S3', () => {
    beforeEach(() => {
      process.env.MOCK_S3 = '1';
    });

    afterEach(() => {
      delete process.env.MOCK_S3;
    });

    it('still requires env config (fails closed) even when mocked', async () => {
      delete process.env.S3_BUCKET;
      await expect(S3Service.putObject('nfe/abc.xml', Buffer.from('x'), 'application/xml')).rejects.toThrow(
        InfrastructureError,
      );
    });

    it('putObject and getSignedUrl skip the network call entirely', async () => {
      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');
      expect(mockSend).not.toHaveBeenCalled();

      const url = await S3Service.getSignedUrl('nfe/abc.pdf');
      expect(mockGetSignedUrl).not.toHaveBeenCalled();
      expect(url).toContain('nfe/abc.pdf');
    });

    it('persists objects on disk in dev offline demo so downloads survive module reloads', async () => {
      process.env.APP_ENV = 'dev';
      process.env.OFFLINE_DEMO = '1';
      const key = `nfe/dev-demo-${Date.now()}.pdf`;
      const payload = Buffer.from('%PDF-1.4\n%%EOF');

      await S3Service.putObject(key, payload, 'application/pdf', { metadata: { 'key-version': 'v1' } });
      S3Service.__clearInMemoryMockObjectsForTests();

      const fetched = await S3Service.getObjectWithMetadata(key);
      expect(fetched.body).toEqual(payload);
      expect(fetched.metadata).toEqual({ 'key-version': 'v1' });

      await S3Service.deleteObject(key);
      delete process.env.OFFLINE_DEMO;
    });
  });
});
