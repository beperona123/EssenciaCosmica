import Redis from 'ioredis';

const globalForRedis = global as unknown as { redis: Redis };

// lazyConnect abre o socket só no primeiro comando para evitar conexões em specs que importam este módulo transitivamente
// REDIS_KEY_PREFIX isola workers paralelos de testes de integração no mesmo banco Redis (vazio em ambientes reais)
export const redis =
  globalForRedis.redis ||
  new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    lazyConnect: true,
    ...(process.env.REDIS_KEY_PREFIX ? { keyPrefix: process.env.REDIS_KEY_PREFIX } : {}),
  });

if (process.env.NODE_ENV !== 'production') globalForRedis.redis = redis;
