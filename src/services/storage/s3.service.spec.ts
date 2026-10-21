import { ExternalServiceError, InfrastructureError } from '@/lib/errors';
import { objectBodySchema, signedUrlSchema } from './s3.schema';

const mockSend = jest.fn();
const mockGetSignedUrl = jest.fn();

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn().mockImplementation(() => ({ send: mockSend })),
  PutObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'PutObjectCommand', input })),
  GetObjectCommand: jest.fn().mockImplementation((input) => ({ commandName: 'GetObjectCommand', input })),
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
    process.env.AWS_ACCESS_KEY_ID = 'AKIAEXAMPLE';
    process.env.AWS_SECRET_ACCESS_KEY = 'secret-example';
    mockSend.mockReset();
    mockGetSignedUrl.mockReset();
  });

  afterAll(() => {
    process.env = ENV;
  });

  describe('S3_ENDPOINT (a local S3-compatible store)', () => {
    const { S3Client } = jest.requireMock('@aws-sdk/client-s3') as { S3Client: jest.Mock };

    beforeEach(() => {
      S3Client.mockClear();
      mockSend.mockResolvedValue({});
    });

    it('targets the endpoint with path-style addressing when the tier is dev', async () => {
      process.env.APP_ENV = 'dev';
      process.env.S3_ENDPOINT = 'http://localhost:9000';

      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

      expect(S3Client).toHaveBeenCalledWith(
        expect.objectContaining({ endpoint: 'http://localhost:9000', forcePathStyle: true }),
      );
    });

    it.each(['test', 'staging', 'production'])('ignores the endpoint when the tier is %s', async (tier) => {
      process.env.APP_ENV = tier;
      process.env.S3_ENDPOINT = 'http://localhost:9000';

      await S3Service.putObject('nfe/abc.xml', Buffer.from('<xml/>'), 'application/xml');

      const [options] = S3Client.mock.calls[0];
      expect(options.endpoint).toBeUndefined();
      expect(options.forcePathStyle).toBeUndefined();
    });

    it('uses AWS itself when no endpoint is configured in dev', async () => {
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

  it('throws InfrastructureError when AWS credentials are unset', async () => {
    delete process.env.AWS_ACCESS_KEY_ID;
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

    it('writes to the media bucket, never the private one, with SSE-S3 and the immutable header', async () => {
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
  });
});
