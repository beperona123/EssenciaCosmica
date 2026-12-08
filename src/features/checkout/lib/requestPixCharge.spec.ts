import axios from 'axios';
import { requestPixCharge } from './requestPixCharge';

jest.mock('axios');
const mockPost = axios.post as jest.Mock;

const CHARGE_1 = {
  brCode: 'BR-CODE-1',
  brCodeBase64: 'data:image/png;base64,1111',
  devMode: false,
  expiresAt: '2030-01-01T14:30:00.000Z',
};

const CHARGE_2 = {
  brCode: 'BR-CODE-2',
  brCodeBase64: 'data:image/png;base64,2222',
  devMode: false,
  expiresAt: '2030-01-01T14:35:00.000Z',
};

describe('requestPixCharge', () => {
  beforeEach(() => {
    mockPost.mockReset();
  });

  it('reuses the in-flight promise for concurrent calls for the same order', async () => {
    let resolveFirst: (val: { data: { data: typeof CHARGE_1 } }) => void = () => {};
    const pendingPromise = new Promise<{ data: { data: typeof CHARGE_1 } }>((resolve) => {
      resolveFirst = resolve;
    });
    mockPost.mockReturnValueOnce(pendingPromise);

    const call1 = requestPixCharge('order-1');
    const call2 = requestPixCharge('order-1');

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      '/api/orders/order-1/pix',
      undefined,
      expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
    );

    resolveFirst({ data: { data: CHARGE_1 } });

    const [res1, res2] = await Promise.all([call1, call2]);
    expect(res1).toEqual(CHARGE_1);
    expect(res2).toEqual(CHARGE_1);
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('sends a new POST when called after the first request settled', async () => {
    mockPost.mockResolvedValueOnce({ data: { data: CHARGE_1 } });
    const res1 = await requestPixCharge('order-1');
    expect(res1).toEqual(CHARGE_1);
    expect(mockPost).toHaveBeenCalledTimes(1);

    mockPost.mockResolvedValueOnce({ data: { data: CHARGE_1 } });
    const res2 = await requestPixCharge('order-1');
    expect(res2).toEqual(CHARGE_1);
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('does not cache a rejected request', async () => {
    mockPost.mockRejectedValueOnce(new Error('Network error'));
    await expect(requestPixCharge('order-err')).rejects.toThrow('Network error');
    expect(mockPost).toHaveBeenCalledTimes(1);

    mockPost.mockResolvedValueOnce({ data: { data: CHARGE_1 } });
    const res = await requestPixCharge('order-err');
    expect(res).toEqual(CHARGE_1);
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it("does not share in-flight requests across different orders", async () => {
    let resolve1: (val: { data: { data: typeof CHARGE_1 } }) => void = () => {};
    let resolve2: (val: { data: { data: typeof CHARGE_2 } }) => void = () => {};
    mockPost.mockReturnValueOnce(new Promise<{ data: { data: typeof CHARGE_1 } }>((r) => { resolve1 = r; }));
    mockPost.mockReturnValueOnce(new Promise<{ data: { data: typeof CHARGE_2 } }>((r) => { resolve2 = r; }));


    const call1 = requestPixCharge('order-a');
    const call2 = requestPixCharge('order-b');

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost).toHaveBeenCalledWith(
      '/api/orders/order-a/pix',
      undefined,
      expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
    );
    expect(mockPost).toHaveBeenCalledWith(
      '/api/orders/order-b/pix',
      undefined,
      expect.objectContaining({ headers: { 'Idempotency-Key': expect.any(String) } }),
    );
    const keyA = mockPost.mock.calls[0][2].headers['Idempotency-Key'];
    const keyB = mockPost.mock.calls[1][2].headers['Idempotency-Key'];
    expect(keyA).not.toBe(keyB);

    resolve1({ data: { data: CHARGE_1 } });
    resolve2({ data: { data: CHARGE_2 } });

    const [res1, res2] = await Promise.all([call1, call2]);
    expect(res1).toEqual(CHARGE_1);
    expect(res2).toEqual(CHARGE_2);
  });
});
