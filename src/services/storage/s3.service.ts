import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ExternalServiceError, InfrastructureError } from '@/lib/errors';

const DEFAULT_TTL_SECONDS = 3600;

interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function config(): S3Config {
  const bucket = process.env.S3_BUCKET;
  const region = process.env.S3_REGION;
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    throw new InfrastructureError('Armazenamento S3 não configurado.');
  }
  return { bucket, region, accessKeyId, secretAccessKey };
}

function client(cfg: S3Config): S3Client {
  return new S3Client({
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
}

/**
 * When set, every method below skips the real AWS call — no network, no
 * real bucket. Mirrors `MOCK_ABACATEPAY`/`MOCK_SUPERFRETE`/`MOCK_DADOSJAH`:
 * env secrets are still required (`config()` runs first, fail-closed), only
 * the network leg is short-circuited. Lets e2e (`tests/e2e/nfe-emission.e2e.ts`)
 * drive a full authorize → store → sign round trip without a real bucket.
 */
function isMocked(): boolean {
  return !!process.env.MOCK_S3;
}

/**
 * Thin `@aws-sdk/client-s3` wrapper — durable storage for the NF-e XML/DANFE
 * (and reusable later for product media).
 */
export class S3Service {
  static async putObject(key: string, body: Buffer | Uint8Array | string, contentType: string): Promise<void> {
    const cfg = config();
    if (isMocked()) return;
    const s3 = client(cfg);
    try {
      await s3.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: key, Body: body, ContentType: contentType }));
    } catch {
      throw new ExternalServiceError('Falha ao enviar arquivo para o armazenamento S3.');
    }
  }

  static async getObject(key: string): Promise<Buffer> {
    const cfg = config();
    if (isMocked()) return Buffer.from('mock-object-body');
    const s3 = client(cfg);
    let result;
    try {
      result = await s3.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
    } catch {
      throw new ExternalServiceError('Falha ao obter arquivo do armazenamento S3.');
    }
    const bytes = await result.Body!.transformToByteArray();
    return Buffer.from(bytes);
  }

  static async getSignedUrl(key: string, ttlSeconds: number = DEFAULT_TTL_SECONDS): Promise<string> {
    const cfg = config();
    if (isMocked()) return `https://mock-s3.local/${cfg.bucket}/${key}?ttl=${ttlSeconds}`;
    const s3 = client(cfg);
    try {
      return await getSignedUrl(s3, new GetObjectCommand({ Bucket: cfg.bucket, Key: key }), {
        expiresIn: ttlSeconds,
      });
    } catch {
      throw new ExternalServiceError('Falha ao gerar URL assinada.');
    }
  }
}
