import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BadGatewayError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../src/errors/AppError.js';
import { JuntosSeFazClient } from '../../src/integrations/juntos-se-faz/juntos-se-faz.client.js';
import { juntosPendingPixFixture } from '../mocks/gateway.mock.js';

describe('JuntosSeFazClient', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('should send Bearer auth header and parse 201 response on createPayment', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(juntosPendingPixFixture), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const client = new JuntosSeFazClient({
      baseUrl: 'https://www.juntosefaz.com.br/gateway/api/v1',
      token: 'test-token',
    });

    const res = await client.createPayment({
      amount: 39.9,
      currency: 'BRL',
      method: 'pix',
    });

    expect(res.id).toBe(juntosPendingPixFixture.id);
    expect(res.simulated).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://www.juntosefaz.com.br/gateway/api/v1/payments',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json',
        }),
      }),
    );
  });

  it('should map 401 invalid_token, 422 invalid_amount, 503 sandbox_unavailable and network errors', async () => {
    const client = new JuntosSeFazClient({
      baseUrl: 'https://www.juntosefaz.com.br/gateway/api/v1',
      token: 'bad-token',
    });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 }),
    ) as typeof fetch;
    await expect(
      client.createPayment({ amount: 10, method: 'pix' }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'invalid_amount' }), { status: 422 }),
    ) as typeof fetch;
    await expect(
      client.createPayment({ amount: -5, method: 'pix' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityError);

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'sandbox_unavailable' }), { status: 503 }),
    ) as typeof fetch;
    await expect(client.getPaymentById('payments_1')).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );

    globalThis.fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('network timeout')) as typeof fetch;
    await expect(client.getPaymentById('payments_1')).rejects.toBeInstanceOf(
      BadGatewayError,
    );
  });
});
