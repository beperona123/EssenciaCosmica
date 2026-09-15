import { InfrastructureError } from '@/lib/errors';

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
