import type { Transacao } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../src/errors/AppError.js';
import type { IPaymentRepository } from '../../src/repositories/payment.repository.js';
import { WebhookService } from '../../src/services/webhook.service.js';

function makeTransaction(overrides: Partial<Transacao> = {}): Transacao {
  return {
    id: 1,
    pedido_id: 'ORD-001',
    usuario_id: 1,
    gateway: 'PAGSMILE',
    gateway_transaction_id: 'PS_TX_100',
    valor: 5000,
    metodo_pagamento: 'PIX',
    status: 'PENDING',
    dados_resposta: null,
    criado_em: new Date('2026-01-01T00:00:00.000Z'),
    atualizado_em: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createMockRepo(): IPaymentRepository {
  return {
    create: vi.fn(),
    updateStatusAndGatewayData: vi.fn(),
    updateStatusIfCurrent: vi.fn(),
    findById: vi.fn(),
    findByGatewayId: vi.fn(),
    findAll: vi.fn(),
  };
}

describe('WebhookService', () => {
  it('should update PENDING transaction atomically on valid PAID notification', async () => {
    const repo = createMockRepo();
    vi.mocked(repo.findByGatewayId).mockResolvedValue(makeTransaction());
    vi.mocked(repo.updateStatusIfCurrent).mockResolvedValue({
      updated: true,
      transaction: makeTransaction({ status: 'PAID' }),
    });

    const service = new WebhookService(repo);
    const result = await service.processPaymentNotification({
      gateway_transaction_id: 'PS_TX_100',
      status: 'PAID',
      event_id: 'evt-1',
    });

    expect(repo.updateStatusIfCurrent).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      received: true,
      idempotent: false,
      transactionId: 1,
      status: 'PAID',
    });
  });

  it('should return idempotent response without writing when transaction is already in target status or event_id already processed', async () => {
    const repo = createMockRepo();
    vi.mocked(repo.findByGatewayId).mockResolvedValue(
      makeTransaction({
        status: 'PAID',
        dados_resposta: { processed_webhook_events: ['evt-1'] },
      }),
    );

    const service = new WebhookService(repo);
    const result = await service.processPaymentNotification({
      gateway_transaction_id: 'PS_TX_100',
      status: 'PAID',
      event_id: 'evt-1',
    });

    expect(repo.updateStatusIfCurrent).not.toHaveBeenCalled();
    expect(result).toEqual({
      received: true,
      idempotent: true,
      transactionId: 1,
      status: 'PAID',
    });
  });

  it('should throw NotFoundError when gateway_transaction_id does not exist', async () => {
    const repo = createMockRepo();
    vi.mocked(repo.findByGatewayId).mockResolvedValue(null);

    const service = new WebhookService(repo);

    await expect(
      service.processPaymentNotification({
        gateway_transaction_id: 'UNKNOWN_TX',
        status: 'PAID',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
