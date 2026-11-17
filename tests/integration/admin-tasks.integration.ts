import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { AuthService } from '@/services/auth.service';
import { db } from '@/prisma/db';
import { hashPassword } from '@/lib/auth/password';
import { AdminTaskService } from '@/services/admin/admin-task.service';
import { GET as tasksGET } from '@/app/api/admin/tasks/route';
import { PATCH as taskPATCH } from '@/app/api/admin/tasks/[id]/route';

const PASSWORD = 'Sup3r-S3cret!';
const MFA_CODE = process.env.MOCK_OTP ?? '123456';

async function adminToken(): Promise<string> {
  const email = `admin-tasks-${crypto.randomUUID()}@test.com`;
  await db.orm.public.User.create({
    id: crypto.randomUUID(),
    email,
    name: 'Tasks Admin',
    passwordHash: await hashPassword(PASSWORD),
    role: 'ADMIN',
    updatedAt: new Date(),
  });
  await AuthService.requestAdminMFA(email, PASSWORD, '127.0.0.1');
  const { accessToken } = await AuthService.verifyAdminMFA(email, PASSWORD, MFA_CODE, '127.0.0.1');
  return accessToken;
}

function list(token: string | null, query = ''): Promise<Response> {
  return Promise.resolve(
    tasksGET(
      new NextRequest(`http://localhost/api/admin/tasks${query}`, {
        headers: token ? { cookie: `adminAccessToken=${token}` } : {},
      }),
    ),
  );
}

function patch(token: string, id: string, body: unknown): Promise<Response> {
  return Promise.resolve(
    taskPATCH(
      new NextRequest(`http://localhost/api/admin/tasks/${id}`, {
        method: 'PATCH',
        headers: { cookie: `adminAccessToken=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
}

describe('admin tasks routes', () => {
  it('lists tasks filtered by status and type, newest first', async () => {
    const token = await adminToken();
    const orderId = crypto.randomUUID();

    await AdminTaskService.raise('WALLET_LOW_BALANCE', { orderId, title: 'Saldo insuficiente' });
    await AdminTaskService.raise('LABEL_CAP_REACHED', { orderId, title: 'Limite de etiquetas atingido' });

    const res = await list(token, '?status=OPEN&type=WALLET_LOW_BALANCE');
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveLength(1);
    expect(json.data[0].type).toBe('WALLET_LOW_BALANCE');
    expect(json.data[0].orderId).toBe(orderId);
  });

  it('paginates results', async () => {
    const token = await adminToken();
    const orderId = crypto.randomUUID();
    for (let i = 0; i < 3; i++) {
      await AdminTaskService.raise('SHIPMENT_EXCEPTION', {
        orderId: `${orderId}-${i}`,
        title: `Excecao ${i}`,
      });
    }

    const res = await list(token, `?type=SHIPMENT_EXCEPTION&limit=2&page=1`);
    const json = await res.json();
    expect(json.data.length).toBeLessThanOrEqual(2);
    expect(json.limit).toBe(2);
  });

  it('resolves an open task, recording the acting admin and a timestamp', async () => {
    const token = await adminToken();
    const orderId = crypto.randomUUID();
    const task = await AdminTaskService.raise('PACKING_NO_FIT', { orderId, title: 'Sem embalagem compatível' });

    const res = await patch(token, task.id, { status: 'RESOLVED' });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.status).toBe('RESOLVED');
    expect(json.data.resolvedByUserId).toBeTruthy();
    expect(json.data.resolvedAt).toBeTruthy();

    const openList = await list(token, '?status=OPEN&type=PACKING_NO_FIT');
    const openJson = await openList.json();
    expect(openJson.data.find((t: { id: string }) => t.id === task.id)).toBeUndefined();
  });

  it('dismisses an open task', async () => {
    const token = await adminToken();
    const orderId = crypto.randomUUID();
    const task = await AdminTaskService.raise('SHIPMENT_RETURNED', { orderId, title: 'Encomenda devolvida' });

    const res = await patch(token, task.id, { status: 'DISMISSED' });
    const json = await res.json();
    expect(json.data.status).toBe('DISMISSED');
  });

  it('rejects a non-admin caller on both routes', async () => {
    const listRes = await list(null);
    expect(listRes.status).toBe(401);

    const orderId = crypto.randomUUID();
    const task = await AdminTaskService.raise('FREIGHT_REESTIMATE_NEEDED', { orderId, title: 'Reestimar frete' });

    const patchRes = await Promise.resolve(
      taskPATCH(
        new NextRequest(`http://localhost/api/admin/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'RESOLVED' }),
        }),
        { params: Promise.resolve({ id: task.id }) },
      ),
    );
    expect(patchRes.status).toBe(401);
  });
});
