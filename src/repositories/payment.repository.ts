import type {
  PaymentGateway,
  PaymentMethod,
  Prisma,
  PrismaClient,
  Transacao,
  TransactionStatus,
} from '@prisma/client';

export interface CreateTransactionData {
  pedido_id: string;
  usuario_id: number;
  gateway?: PaymentGateway;
  valor: number;
  metodo_pagamento: PaymentMethod;
  status: TransactionStatus;
  pix_code?: string;
  dados_resposta?: Prisma.InputJsonValue;
}

export interface UpdateTransactionGatewayData {
  status?: TransactionStatus;
  gateway_transaction_id?: string;
  pix_code?: string;
  dados_resposta?: Prisma.InputJsonValue;
}

export interface AtomicStatusUpdateResult {
  updated: boolean;
  transaction: Transacao;
}

export interface FindAllTransactionsParams {
  page: number;
  limit: number;
  usuario_id?: number;
  status?: TransactionStatus;
  pedido_id?: string;
}

export interface PaginatedTransactionsResult {
  data: Transacao[];
  total: number;
}

export interface IPaymentRepository {
  create(data: CreateTransactionData): Promise<Transacao>;
  updateStatusAndGatewayData(
    id: number,
    data: UpdateTransactionGatewayData,
  ): Promise<Transacao>;
  updateStatusIfCurrent(
    id: number,
    expectedStatus: TransactionStatus,
    newStatus: TransactionStatus,
    dadosResposta: Prisma.InputJsonValue,
  ): Promise<AtomicStatusUpdateResult>;
  findById(id: number): Promise<Transacao | null>;
  findByGatewayId(gatewayTransactionId: string): Promise<Transacao | null>;
  findAll(
    params: FindAllTransactionsParams,
  ): Promise<PaginatedTransactionsResult>;
}

export class PaymentRepository implements IPaymentRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateTransactionData): Promise<Transacao> {
    return this.db.transacao.create({
      data: {
        pedido_id: data.pedido_id,
        usuario_id: data.usuario_id,
        gateway: data.gateway,
        valor: data.valor,
        metodo_pagamento: data.metodo_pagamento,
        status: data.status,
        pix_code: data.pix_code,
        dados_resposta: data.dados_resposta,
      },
    });
  }

  async updateStatusAndGatewayData(
    id: number,
    data: UpdateTransactionGatewayData,
  ): Promise<Transacao> {
    return this.db.transacao.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.gateway_transaction_id !== undefined
          ? { gateway_transaction_id: data.gateway_transaction_id }
          : {}),
        ...(data.pix_code !== undefined ? { pix_code: data.pix_code } : {}),
        ...(data.dados_resposta !== undefined
          ? { dados_resposta: data.dados_resposta }
          : {}),
      },
    });
  }

  async updateStatusIfCurrent(
    id: number,
    expectedStatus: TransactionStatus,
    newStatus: TransactionStatus,
    dadosResposta: Prisma.InputJsonValue,
  ): Promise<AtomicStatusUpdateResult> {
    return this.db.$transaction(async (tx) => {
      const result = await tx.transacao.updateMany({
        where: {
          id,
          status: expectedStatus,
        },
        data: {
          status: newStatus,
          dados_resposta: dadosResposta,
        },
      });

      const current = await tx.transacao.findUniqueOrThrow({
        where: { id },
      });

      return {
        updated: result.count > 0,
        transaction: current,
      };
    });
  }

  async findById(id: number): Promise<Transacao | null> {
    return this.db.transacao.findUnique({
      where: { id },
    });
  }

  async findByGatewayId(
    gatewayTransactionId: string,
  ): Promise<Transacao | null> {
    return this.db.transacao.findUnique({
      where: { gateway_transaction_id: gatewayTransactionId },
    });
  }

  async findAll(
    params: FindAllTransactionsParams,
  ): Promise<PaginatedTransactionsResult> {
    const { page, limit, usuario_id, status, pedido_id } = params;
    const skip = (page - 1) * limit;

    const where: Prisma.TransacaoWhereInput = {
      ...(usuario_id !== undefined ? { usuario_id } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(pedido_id ? { pedido_id } : {}),
    };

    const [data, total] = await Promise.all([
      this.db.transacao.findMany({
        where,
        skip,
        take: limit,
        orderBy: { criado_em: 'desc' },
      }),
      this.db.transacao.count({ where }),
    ]);

    return { data, total };
  }
}
