import type { Role, Transacao, Usuario } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  BadGatewayError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../src/errors/AppError.js';
import type { IPaymentGatewayClient } from '../../src/integrations/payment-gateway.client.js';
import type { IPaymentRepository } from '../../src/repositories/payment.repository.js';
import type { IUserRepository } from '../../src/repositories/user.repository.js';
import type { CreatePaymentInput } from '../../src/schemas/payment.schema.js';
import { PaymentService } from '../../src/services/payment.service.js';

function makeUser(overrides: Partial<Usuario> = {}): Usuario {
  return {
    id: 1,
    nome: 'Pagador',
    email: 'payer@example.com',
    senha_hash: 'hash',
    role: 'USER' as Role,
    ativo: true,
    criado_em: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeTransaction(overrides: Partial<Transacao> = {}): Transacao {
  return {
    id: 1,
    pedido_id: 'ORD-001',
    usuario_id: 1,
    gateway: 'PAGSMILE',
    gateway_transaction_id: null,
    valor: 10000,
    metodo_pagamento: 'PIX',
    status: 'PENDING',
    dados_resposta: null,
    criado_em: new Date('2026-01-01T00:00:00.000Z'),
    atualizado_em: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

const validInput: CreatePaymentInput = {
  pedido_id: 'ORD-001',
  valor: 10000,
  metodo_pagamento: 'PIX',
  gateway: 'PAGSMILE',
  descricao: 'Assinatura',
  pagador: {
    nome: 'João Silva',
    email: 'joao@example.com',
    telefone: '5511987654321',
    documento_tipo: 'CPF',
    documento_numero: '11032341882',
  },
};

function createDeps() {
  const paymentRepo: IPaymentRepository = {
    create: vi.fn(),
    updateStatusAndGatewayData: vi.fn(),
    updateStatusIfCurrent: vi.fn(),
    findById: vi.fn(),
    findByGatewayId: vi.fn(),
    findAll: vi.fn(),
  };

  const userRepo: IUserRepository = {
    create: vi.fn(),
    findByEmail: vi.fn(),
    findById: vi.fn(),
    findAll: vi.fn(),
  };

  const gatewayClient: IPaymentGatewayClient = {
    createPayment: vi.fn(),
    queryPayment: vi.fn(),
  };

  return { paymentRepo, userRepo, gatewayClient };
}

describe('PaymentService', () => {
  it('should persist PENDING transaction, call gateway and update with gateway_transaction_id on success', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 42 }));
    vi.mocked(gatewayClient.createPayment).mockResolvedValue({
      gatewayTransactionId: 'PS_TX_42',
      status: 'PENDING',
      qrCode: '000201PIX',
      rawResponse: { code: '10000', trade_no: 'PS_TX_42' },
    });
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({
        id: 42,
        gateway_transaction_id: 'PS_TX_42',
        status: 'PENDING',
        dados_resposta: { qr_code: '000201PIX' },
      }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);
    const result = await service.createPayment(1, validInput);

    expect(paymentRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'PENDING', valor: 10000 }),
    );
    expect(gatewayClient.createPayment).toHaveBeenCalledTimes(1);
    expect(paymentRepo.updateStatusAndGatewayData).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        gateway_transaction_id: 'PS_TX_42',
        status: 'PENDING',
      }),
    );
    expect(result.gateway_transaction_id).toBe('PS_TX_42');
  });

  it('should mark transaction as FAILED and rethrow UnprocessableEntityError on gateway rejection', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 7 }));
    vi.mocked(gatewayClient.createPayment).mockRejectedValue(
      new UnprocessableEntityError('Card declined', 'GATEWAY_PAYMENT_REJECTED'),
    );
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({ id: 7, status: 'FAILED' }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    await expect(service.createPayment(1, validInput)).rejects.toBeInstanceOf(
      UnprocessableEntityError,
    );
    expect(paymentRepo.updateStatusAndGatewayData).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('should wrap unexpected gateway network errors as BadGatewayError and mark transaction FAILED', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 8 }));
    vi.mocked(gatewayClient.createPayment).mockRejectedValue(
      new Error('ECONNRESET'),
    );
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({ id: 8, status: 'FAILED' }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    await expect(service.createPayment(1, validInput)).rejects.toBeInstanceOf(
      BadGatewayError,
    );
    expect(paymentRepo.updateStatusAndGatewayData).toHaveBeenCalledWith(
      8,
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('should reject mismatched CPF/CNPJ document length with BadRequestError', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    await expect(
      service.createPayment(1, {
        ...validInput,
        pagador: {
          ...validInput.pagador,
          documento_tipo: 'CNPJ',
          documento_numero: '11032341882',
        },
      }),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(paymentRepo.create).not.toHaveBeenCalled();
  });

  it('should enforce ownership on getPaymentById and sync PENDING transactions', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    vi.mocked(paymentRepo.findById).mockResolvedValueOnce(null);
    await expect(
      service.getPaymentById(999, { id: 1, role: 'USER' }),
    ).rejects.toBeInstanceOf(NotFoundError);

    vi.mocked(paymentRepo.findById).mockResolvedValueOnce(
      makeTransaction({ id: 1, usuario_id: 2 }),
    );
    await expect(
      service.getPaymentById(1, { id: 1, role: 'USER' }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    vi.mocked(paymentRepo.findById).mockResolvedValueOnce(
      makeTransaction({
        id: 1,
        usuario_id: 1,
        status: 'PENDING',
        gateway_transaction_id: 'PS_1',
      }),
    );
    vi.mocked(gatewayClient.queryPayment).mockResolvedValueOnce({
      gatewayTransactionId: 'PS_1',
      status: 'PAID',
      rawResponse: { trade_status: 'SUCCESS' },
    });
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValueOnce(
      makeTransaction({
        id: 1,
        usuario_id: 1,
        status: 'PAID',
        gateway_transaction_id: 'PS_1',
      }),
    );

    const synced = await service.getPaymentById(1, { id: 1, role: 'USER' });
    expect(synced.status).toBe('PAID');
  });
});
