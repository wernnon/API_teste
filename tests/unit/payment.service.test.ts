import type { Role, Transacao, Usuario } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  BadGatewayError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../src/errors/AppError.js';
import type { IPaymentRepository } from '../../src/repositories/payment.repository.js';
import type { IUserRepository } from '../../src/repositories/user.repository.js';
import type { CreatePaymentInput } from '../../src/schemas/payment.schema.js';
import { PaymentService } from '../../src/services/payment.service.js';
import {
  createInvalidAmountError,
  createInvalidTokenError,
  createMockJuntosClient,
  createSandboxUnavailableError,
  juntosApprovedPixFixture,
  juntosPendingPixFixture,
} from '../mocks/gateway.mock.js';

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
    gateway: 'JUNTOS_SE_FAZ',
    gateway_transaction_id: null,
    valor: 39.9,
    metodo_pagamento: 'PIX',
    status: 'PENDING',
    pix_code: null,
    dados_resposta: null,
    criado_em: new Date('2026-01-01T00:00:00.000Z'),
    atualizado_em: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

const validInput: CreatePaymentInput = {
  pedido_id: 'ORD-001',
  amount: 39.9,
  currency: 'BRL',
  metodo_pagamento: 'PIX',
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

  const gatewayClient = createMockJuntosClient();

  return { paymentRepo, userRepo, gatewayClient };
}

describe('PaymentService (Juntos Se Faz)', () => {
  it('should persist PENDING transaction, call Juntos Se Faz and store id, pix_code and status', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 42 }));
    vi.mocked(gatewayClient.createPayment).mockResolvedValue(
      juntosApprovedPixFixture,
    );
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({
        id: 42,
        gateway_transaction_id: juntosApprovedPixFixture.id,
        status: 'APPROVED',
        pix_code: juntosApprovedPixFixture.pix_code ?? null,
        dados_resposta: juntosApprovedPixFixture,
      }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);
    const result = await service.createPayment(1, validInput);

    expect(paymentRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'PENDING',
        gateway: 'JUNTOS_SE_FAZ',
        valor: 39.9,
      }),
    );
    expect(gatewayClient.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 39.9,
        currency: 'BRL',
        method: 'pix',
        reference: 'ORD-001-42',
      }),
    );
    expect(paymentRepo.updateStatusAndGatewayData).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        gateway_transaction_id: 'payments_demo',
        status: 'APPROVED',
        pix_code: 'SIMULATED_PIX_NOT_PAYABLE_payments_demo',
      }),
    );
    expect(result.gateway_transaction_id).toBe('payments_demo');
    expect(result.status).toBe('APPROVED');
    expect(result.pix_code).toBe('SIMULATED_PIX_NOT_PAYABLE_payments_demo');
  });

  it('should mark transaction FAILED and propagate 422 invalid_amount error', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 7 }));
    vi.mocked(gatewayClient.createPayment).mockRejectedValue(
      createInvalidAmountError(),
    );
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({ id: 7, status: 'FAILED' }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    await expect(service.createPayment(1, validInput)).rejects.toMatchObject({
      statusCode: 422,
      code: 'invalid_amount',
    });
    expect(
      UnprocessableEntityError.prototype.isPrototypeOf(
        await service
          .createPayment(1, validInput)
          .catch((err: unknown) => err as object),
      ),
    ).toBe(true);
    expect(paymentRepo.updateStatusAndGatewayData).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: 'FAILED' }),
    );
  });

  it('should mark transaction FAILED and propagate 401 invalid_token and 503 sandbox_unavailable errors', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    vi.mocked(userRepo.findById).mockResolvedValue(makeUser());
    vi.mocked(paymentRepo.create).mockResolvedValue(makeTransaction({ id: 9 }));
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValue(
      makeTransaction({ id: 9, status: 'FAILED' }),
    );

    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    vi.mocked(gatewayClient.createPayment).mockRejectedValueOnce(
      createInvalidTokenError(),
    );
    await expect(service.createPayment(1, validInput)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );

    vi.mocked(gatewayClient.createPayment).mockRejectedValueOnce(
      createSandboxUnavailableError(),
    );
    await expect(service.createPayment(1, validInput)).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );

    vi.mocked(gatewayClient.createPayment).mockRejectedValueOnce(
      new Error('ECONNRESET'),
    );
    await expect(service.createPayment(1, validInput)).rejects.toBeInstanceOf(
      BadGatewayError,
    );
  });

  it('should reject non-positive amount or mismatched CPF/CNPJ before persisting', async () => {
    const { paymentRepo, userRepo, gatewayClient } = createDeps();
    const service = new PaymentService(paymentRepo, userRepo, gatewayClient);

    await expect(
      service.createPayment(1, { ...validInput, amount: 0 }),
    ).rejects.toBeInstanceOf(BadRequestError);

    await expect(
      service.createPayment(1, {
        ...validInput,
        pagador: {
          ...validInput.pagador!,
          documento_tipo: 'CNPJ',
          documento_numero: '11032341882',
        },
      }),
    ).rejects.toBeInstanceOf(BadRequestError);

    expect(paymentRepo.create).not.toHaveBeenCalled();
  });

  it('should enforce ownership on getPaymentById and refresh PENDING transactions from Juntos Se Faz', async () => {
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
        gateway_transaction_id: juntosPendingPixFixture.id,
      }),
    );
    vi.mocked(gatewayClient.getPaymentById).mockResolvedValueOnce(
      juntosApprovedPixFixture,
    );
    vi.mocked(paymentRepo.updateStatusAndGatewayData).mockResolvedValueOnce(
      makeTransaction({
        id: 1,
        usuario_id: 1,
        status: 'APPROVED',
        gateway_transaction_id: juntosPendingPixFixture.id,
        pix_code: juntosApprovedPixFixture.pix_code ?? null,
      }),
    );

    const synced = await service.getPaymentById(1, { id: 1, role: 'USER' }, true);
    expect(gatewayClient.getPaymentById).toHaveBeenCalledWith(
      juntosPendingPixFixture.id,
    );
    expect(synced.status).toBe('APPROVED');
    expect(synced.pix_code).toBe('SIMULATED_PIX_NOT_PAYABLE_payments_demo');
  });
});
