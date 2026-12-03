import { vi } from 'vitest';
import {
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../src/errors/AppError.js';
import type { IJuntosSeFazClient } from '../../src/integrations/juntos-se-faz/juntos-se-faz.client.js';
import type { JuntosPaymentResponse } from '../../src/integrations/juntos-se-faz/juntos-se-faz.types.js';

export const juntosPendingPixFixture: JuntosPaymentResponse = {
  id: 'payments_demo_pending',
  type: 'payments',
  amount: 39.9,
  currency: 'BRL',
  reference: 'ORD-001-1',
  method: 'pix',
  status: 'pending',
  environment: 'staging',
  simulated: true,
  created_at: '2026-12-03T12:00:00.000Z',
  pix_code: 'SIMULATED_PIX_NOT_PAYABLE_payments_demo_pending',
};

export const juntosApprovedPixFixture: JuntosPaymentResponse = {
  id: 'payments_demo',
  type: 'payments',
  amount: 39.9,
  currency: 'BRL',
  reference: 'ORD-001-1',
  method: 'pix',
  status: 'approved',
  environment: 'staging',
  simulated: true,
  created_at: '2026-12-03T12:00:00.000Z',
  pix_code: 'SIMULATED_PIX_NOT_PAYABLE_payments_demo',
};

export function createInvalidTokenError(): UnauthorizedError {
  return new UnauthorizedError(
    'Juntos Se Faz authentication failed: invalid or missing bearer token',
    'invalid_token',
    { httpStatus: 401, response: { error: 'invalid_token' } },
  );
}

export function createInvalidAmountError(): UnprocessableEntityError {
  return new UnprocessableEntityError(
    'Juntos Se Faz rejected payment payload (invalid amount or parameters)',
    'invalid_amount',
    { httpStatus: 422, response: { error: 'invalid_amount' } },
  );
}

export function createSandboxUnavailableError(): ServiceUnavailableError {
  return new ServiceUnavailableError(
    'Juntos Se Faz sandbox environment is temporarily unavailable',
    'sandbox_unavailable',
    { httpStatus: 503, response: { error: 'sandbox_unavailable' } },
  );
}

export function createMockJuntosClient(): IJuntosSeFazClient {
  return {
    createPayment: vi.fn().mockResolvedValue(juntosPendingPixFixture),
    getPaymentById: vi.fn().mockResolvedValue(juntosApprovedPixFixture),
    createPix: vi.fn().mockResolvedValue(juntosPendingPixFixture),
  };
}
