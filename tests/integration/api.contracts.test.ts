import type { Prisma, Role, Transacao, TransactionStatus, Usuario } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IPaymentGatewayClient } from '../../src/integrations/payment-gateway.client.js';
import type {
  AtomicStatusUpdateResult,
  CreateTransactionData,
  FindAllTransactionsParams,
  IPaymentRepository,
  PaginatedTransactionsResult,
  UpdateTransactionGatewayData,
} from '../../src/repositories/payment.repository.js';
import type {
  CreateUserData,
  FindAllUsersParams,
  IUserRepository,
  PaginatedUsersResult,
} from '../../src/repositories/user.repository.js';
import { buildApp } from '../../src/server.js';
import { PaymentService } from '../../src/services/payment.service.js';
import { UserService } from '../../src/services/user.service.js';
import { WebhookService } from '../../src/services/webhook.service.js';

class InMemoryUserRepository implements IUserRepository {
  private users: Usuario[] = [];
  private seq = 1;

  async create(data: CreateUserData): Promise<Usuario> {
    const user: Usuario = {
      id: this.seq++,
      nome: data.nome,
      email: data.email,
      senha_hash: data.senha_hash,
      role: data.role ?? ('USER' as Role),
      ativo: true,
      criado_em: new Date(),
    };
    this.users.push(user);
    return user;
  }

  async findByEmail(email: string): Promise<Usuario | null> {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findById(id: number): Promise<Usuario | null> {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findAll(params: FindAllUsersParams): Promise<PaginatedUsersResult> {
    const filtered = params.search
      ? this.users.filter(
          (u) =>
            u.nome.toLowerCase().includes(params.search!.toLowerCase()) ||
            u.email.toLowerCase().includes(params.search!.toLowerCase()),
        )
      : this.users;

    const skip = (params.page - 1) * params.limit;
    return {
      data: filtered.slice(skip, skip + params.limit),
      total: filtered.length,
    };
  }
}

class InMemoryPaymentRepository implements IPaymentRepository {
  private transactions: Transacao[] = [];
  private seq = 1;

  async create(data: CreateTransactionData): Promise<Transacao> {
    const now = new Date();
    const tx: Transacao = {
      id: this.seq++,
      pedido_id: data.pedido_id,
      usuario_id: data.usuario_id,
      gateway: data.gateway,
      gateway_transaction_id: null,
      valor: data.valor,
      metodo_pagamento: data.metodo_pagamento,
      status: data.status,
      dados_resposta: (data.dados_resposta as Prisma.JsonValue) ?? null,
      criado_em: now,
      atualizado_em: now,
    };
    this.transactions.push(tx);
    return tx;
  }

  async updateStatusAndGatewayData(
    id: number,
    data: UpdateTransactionGatewayData,
  ): Promise<Transacao> {
    const tx = this.transactions.find((t) => t.id === id);
    if (!tx) throw new Error('Transaction not found');
    if (data.status !== undefined) tx.status = data.status;
    if (data.gateway_transaction_id !== undefined) {
      tx.gateway_transaction_id = data.gateway_transaction_id;
    }
    if (data.dados_resposta !== undefined) {
      tx.dados_resposta = data.dados_resposta as Prisma.JsonValue;
    }
    tx.atualizado_em = new Date();
    return { ...tx };
  }

  async updateStatusIfCurrent(
    id: number,
    expectedStatus: TransactionStatus,
    newStatus: TransactionStatus,
    dadosResposta: Prisma.InputJsonValue,
  ): Promise<AtomicStatusUpdateResult> {
    const tx = this.transactions.find((t) => t.id === id);
    if (!tx) throw new Error('Transaction not found');
    if (tx.status !== expectedStatus) {
      return { updated: false, transaction: { ...tx } };
    }
    tx.status = newStatus;
    tx.dados_resposta = dadosResposta as Prisma.JsonValue;
    tx.atualizado_em = new Date();
    return { updated: true, transaction: { ...tx } };
  }

  async findById(id: number): Promise<Transacao | null> {
    const tx = this.transactions.find((t) => t.id === id);
    return tx ? { ...tx } : null;
  }

  async findByGatewayId(
    gatewayTransactionId: string,
  ): Promise<Transacao | null> {
    const tx = this.transactions.find(
      (t) => t.gateway_transaction_id === gatewayTransactionId,
    );
    return tx ? { ...tx } : null;
  }

  async findAll(
    params: FindAllTransactionsParams,
  ): Promise<PaginatedTransactionsResult> {
    const filtered = this.transactions.filter((t) => {
      if (params.usuario_id !== undefined && t.usuario_id !== params.usuario_id) {
        return false;
      }
      if (params.status !== undefined && t.status !== params.status) {
        return false;
      }
      if (params.pedido_id && t.pedido_id !== params.pedido_id) {
        return false;
      }
      return true;
    });

    const skip = (params.page - 1) * params.limit;
    return {
      data: filtered.slice(skip, skip + params.limit),
      total: filtered.length,
    };
  }
}

describe('API HTTP Contracts Integration', () => {
  let app: FastifyInstance;
  let userRepo: InMemoryUserRepository;
  let paymentRepo: InMemoryPaymentRepository;
  let gatewayClient: IPaymentGatewayClient;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    userRepo = new InMemoryUserRepository();
    paymentRepo = new InMemoryPaymentRepository();
    gatewayClient = {
      createPayment: vi.fn().mockResolvedValue({
        gatewayTransactionId: 'PS_INT_100',
        status: 'PENDING',
        qrCode: '000201PIX_INTEGRATION',
        rawResponse: { code: '10000', trade_no: 'PS_INT_100' },
      }),
      queryPayment: vi.fn().mockResolvedValue({
        gatewayTransactionId: 'PS_INT_100',
        status: 'PENDING',
        rawResponse: { code: '10000', trade_status: 'INITIAL' },
      }),
    };

    const userService = new UserService(userRepo);
    const paymentService = new PaymentService(
      paymentRepo,
      userRepo,
      gatewayClient,
    );
    const webhookService = new WebhookService(paymentRepo);

    app = await buildApp({
      jwtSecret: 'integration-test-jwt-secret',
      userService,
      paymentService,
      webhookService,
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('should serve /health, validate query params, and handle 404 routes cleanly', async () => {
    const okRes = await app.inject({ method: 'GET', url: '/health' });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({ status: 'ok', service: 'payment-api' });

    const badQuery = await app.inject({
      method: 'GET',
      url: '/health?probe=invalid',
    });
    expect(badQuery.statusCode).toBe(400);
    expect(badQuery.json()).toMatchObject({
      status: 'error',
      code: 'VALIDATION_ERROR',
    });

    const notFound = await app.inject({
      method: 'GET',
      url: '/rota-inexistente',
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toMatchObject({
      status: 'error',
      code: 'NOT_FOUND',
    });
  });

  it('should enforce registration, login, JWT protection, and RBAC on /api/users', async () => {
    const unauthUsers = await app.inject({
      method: 'GET',
      url: '/api/users',
    });
    expect(unauthUsers.statusCode).toBe(401);

    const invalidToken = await app.inject({
      method: 'GET',
      url: '/api/users',
      headers: { authorization: 'Bearer invalid.jwt.token' },
    });
    expect(invalidToken.statusCode).toBe(401);

    const registerRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        nome: 'Carlos Cliente',
        email: 'carlos@example.com',
        senha: 'password123',
      },
    });
    expect(registerRes.statusCode).toBe(201);
    expect(registerRes.json()).not.toHaveProperty('senha_hash');

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        nome: 'Carlos Cliente',
        email: 'carlos@example.com',
        senha: 'password123',
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json()).toMatchObject({ code: 'EMAIL_EXISTS' });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'carlos@example.com',
        senha: 'password123',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { token } = loginRes.json<{ token: string }>();
    expect(token).toBeTruthy();

    const usersList = await app.inject({
      method: 'GET',
      url: '/api/users',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(usersList.statusCode).toBe(200);
    expect(usersList.json().data).toHaveLength(1);

    const forbiddenAdminCreate = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        nome: 'Novo Admin',
        email: 'admin@example.com',
        senha: 'password123',
        role: 'ADMIN',
      },
    });
    expect(forbiddenAdminCreate.statusCode).toBe(403);
  });

  it('should handle full payment lifecycle and idempotent webhook processing', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        nome: 'Pagador API',
        email: 'pagador@example.com',
        senha: 'password123',
      },
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: 'pagador@example.com',
        senha: 'password123',
      },
    });
    const { token } = loginRes.json<{ token: string }>();

    const badAmount = await app.inject({
      method: 'POST',
      url: '/api/payments',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        pedido_id: 'ORD-0',
        valor: -100,
        metodo_pagamento: 'PIX',
        pagador: {
          nome: 'Pagador API',
          email: 'pagador@example.com',
          telefone: '5511987654321',
          documento_tipo: 'CPF',
          documento_numero: '11032341882',
        },
      },
    });
    expect(badAmount.statusCode).toBe(400);

    const createPayment = await app.inject({
      method: 'POST',
      url: '/api/payments',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        pedido_id: 'ORD-200',
        valor: 25000,
        metodo_pagamento: 'PIX',
        pagador: {
          nome: 'Pagador API',
          email: 'pagador@example.com',
          telefone: '5511987654321',
          documento_tipo: 'CPF',
          documento_numero: '11032341882',
        },
      },
    });
    expect(createPayment.statusCode).toBe(201);
    const createdTx = createPayment.json<{
      id: number;
      status: string;
      gateway_transaction_id: string;
    }>();
    expect(createdTx.status).toBe('PENDING');
    expect(createdTx.gateway_transaction_id).toBe('PS_INT_100');

    const getPayment = await app.inject({
      method: 'GET',
      url: `/api/payments/${createdTx.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getPayment.statusCode).toBe(200);

    const missingPayment = await app.inject({
      method: 'GET',
      url: '/api/payments/999999',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(missingPayment.statusCode).toBe(404);

    const badWebhook = await app.inject({
      method: 'POST',
      url: '/api/webhooks/payment',
      payload: { status: 'PAID' },
    });
    expect(badWebhook.statusCode).toBe(400);

    const webhookFirst = await app.inject({
      method: 'POST',
      url: '/api/webhooks/payment',
      payload: {
        gateway_transaction_id: 'PS_INT_100',
        status: 'PAID',
        event_id: 'evt-int-1',
      },
    });
    expect(webhookFirst.statusCode).toBe(200);
    expect(webhookFirst.json()).toMatchObject({
      received: true,
      idempotent: false,
      status: 'PAID',
    });

    const webhookDuplicate = await app.inject({
      method: 'POST',
      url: '/api/webhooks/payment',
      payload: {
        gateway_transaction_id: 'PS_INT_100',
        status: 'PAID',
        event_id: 'evt-int-1',
      },
    });
    expect(webhookDuplicate.statusCode).toBe(200);
    expect(webhookDuplicate.json()).toMatchObject({
      received: true,
      idempotent: true,
      status: 'PAID',
    });
  });

  it('should expose valid OpenAPI 3.0 spec with all routes at /docs/json', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(spec.openapi).toMatch(/^3\.0\./);
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/health',
        '/api/auth/register',
        '/api/auth/login',
        '/api/users',
        '/api/payments',
        '/api/payments/{id}',
        '/api/webhooks/payment',
      ]),
    );
  });
});
