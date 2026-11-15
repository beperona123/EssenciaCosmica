import { NextRequest } from 'next/server';
import { GET as getLive } from '@/app/api/health/live/route';
import { GET as getReady } from '@/app/api/health/ready/route';

describe('Health endpoints integration', () => {
  it('GET /api/health/live returns 200 ok with no-store Cache-Control', async () => {
    const req = new NextRequest('http://localhost:3000/api/health/live');
    const res = await getLive(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready returns 200 ok against real PostgreSQL, contract marker, and Redis', async () => {
    const req = new NextRequest('http://localhost:3000/api/health/ready');
    const res = await getReady(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(body).toEqual({
      status: 'ok',
      checks: {
        database: 'ok',
        migrations: 'ok',
        redis: 'ok',
      },
    });
  });
});
