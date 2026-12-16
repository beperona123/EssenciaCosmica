import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ExternalServiceError, InfrastructureError } from '@/lib/errors';
import { getTier, isMockEnabled } from '@/lib/env';
import { parseProviderResponse } from '@/lib/providerContract';
import { objectBodySchema, signedUrlSchema } from './s3.schema';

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
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    throw new InfrastructureError('Armazenamento S3 não configurado.');
  }
  return { bucket, region, accessKeyId, secretAccessKey };
}

// Bucket de mídia de produtos separado do bucket fiscal com KMS (usa SSE-S3)
function mediaConfig(): S3Config {
  const bucket = process.env.S3_MEDIA_BUCKET;
  if (!bucket) throw new InfrastructureError('Bucket de mídia S3 não configurado.');
  return { ...config(), bucket };
}

// Chaves de mídia usam hash de conteúdo, portanto o conteúdo de cada chave é imutável
const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';

// Aponta para endpoints S3-compatíveis (RustFS em dev, R2 em staging/produção) com path-style; ignorado em test
function endpointOverride(): { endpoint: string; forcePathStyle: true } | Record<string, never> {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  if (!endpoint || getTier() === 'test') return {};
  return { endpoint, forcePathStyle: true };
}

function client(cfg: S3Config): S3Client {
  return new S3Client({
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    ...endpointOverride(),
  });
}

// Ativado em e2e para pular chamadas de rede mantendo a validação fail-closed de config()
function isMocked(): boolean {
  return isMockEnabled('MOCK_S3');
}

export interface S3PutObjectOptions {
  metadata?: Record<string, string>;
}

export interface S3ObjectWithMetadata {
  body: Buffer;
  metadata: Record<string, string>;
}

const mockObjects = new Map<string, S3ObjectWithMetadata>();

function normalizeMetadata(raw: Record<string, string> | undefined): Record<string, string> {
  if (!raw) return {};
  const normalized: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') {
      normalized[k.toLowerCase()] = v;
    }
  }
  return normalized;
}

export class S3Service {
  static async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
    options?: S3PutObjectOptions,
  ): Promise<void> {
    const cfg = config();
    if (isMocked()) {
      mockObjects.set(key, {
        body: Buffer.isBuffer(body) ? Buffer.from(body) : Buffer.from(body),
        metadata: normalizeMetadata(options?.metadata),
      });
      return;
    }
    const s3 = client(cfg);
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ...(options?.metadata ? { Metadata: options.metadata } : {}),
        }),
      );
    } catch (cause) {
      throw new ExternalServiceError('Falha ao enviar arquivo para o armazenamento S3.', { cause });
    }
  }

  static async putMediaObject(key: string, body: Buffer, contentType: string): Promise<void> {
    const cfg = mediaConfig();
    if (isMocked()) return;
    const sse = process.env.S3_ENDPOINT?.trim() ? {} : { ServerSideEncryption: 'AES256' as const };
    try {
      await client(cfg).send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: MEDIA_CACHE_CONTROL,
          ...sse,
        }),
      );
    } catch (cause) {
      throw new ExternalServiceError('Falha ao enviar mídia para o armazenamento S3.', { cause });
    }
  }

  // Usado apenas pelo job de limpeza de staging
  static async deleteObject(key: string): Promise<void> {
    const cfg = config();
    if (isMocked()) {
      mockObjects.delete(key);
      return;
    }
    try {
      await client(cfg).send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    } catch (cause) {
      throw new ExternalServiceError('Falha ao remover arquivo do armazenamento S3.', { cause });
    }
  }

  static async getObject(key: string): Promise<Buffer> {
    const { body } = await this.getObjectWithMetadata(key);
    return body;
  }

  static async getObjectWithMetadata(key: string): Promise<S3ObjectWithMetadata> {
    const cfg = config();
    if (isMocked()) {
      const stored = mockObjects.get(key);
      const bytes = stored?.body ?? Buffer.from('mock-object-body');
      return {
        body: Buffer.from(parseProviderResponse('S3', objectBodySchema, bytes)),
        metadata: stored?.metadata ?? {},
      };
    }
    const { bytes, metadata } = await fetchObjectWithMetadata(cfg, key);
    return {
      body: Buffer.from(parseProviderResponse('S3', objectBodySchema, bytes)),
      metadata,
    };
  }

  static async getSignedUrl(key: string, ttlSeconds: number = DEFAULT_TTL_SECONDS): Promise<string> {
    const cfg = config();
    let url: unknown;
    if (isMocked()) {
      url = `https://mock-s3.local/${cfg.bucket}/${key}?ttl=${ttlSeconds}`;
    } else {
      try {
        url = await getSignedUrl(client(cfg), new GetObjectCommand({ Bucket: cfg.bucket, Key: key }), {
          expiresIn: ttlSeconds,
        });
      } catch (cause) {
        throw new ExternalServiceError('Falha ao gerar URL assinada.', { cause });
      }
    }
    return parseProviderResponse('S3', signedUrlSchema, url);
  }
}

/** The object's bytes and normalized metadata, or `undefined` body when S3 returned none — left to the contract check to reject. */
async function fetchObjectWithMetadata(
  cfg: S3Config,
  key: string,
): Promise<{ bytes: Uint8Array | undefined; metadata: Record<string, string> }> {
  let result;
  try {
    result = await client(cfg).send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
  } catch (cause) {
    throw new ExternalServiceError('Falha ao obter arquivo do armazenamento S3.', { cause });
  }
  return {
    bytes: await result.Body?.transformToByteArray(),
    metadata: normalizeMetadata(result.Metadata),
  };
}
