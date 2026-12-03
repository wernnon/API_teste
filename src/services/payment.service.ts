import {
  PaymentMethod,
  Prisma,
  Role,
  TransactionStatus,
  type Transacao,
} from '@prisma/client';
import {
  AppError,
  BadGatewayError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../errors/AppError.js';
import type { IJuntosSeFazClient } from '../integrations/juntos-se-faz/juntos-se-faz.client.js';
import type {
  JuntosPaymentMethod,
  JuntosPaymentStatus,
} from '../integrations/juntos-se-faz/juntos-se-faz.types.js';
import type { IPaymentRepository } from '../repositories/payment.repository.js';
import type { IUserRepository } from '../repositories/user.repository.js';
import type {
  CreatePaymentInput,
  ListPaymentsQuery,
} from '../schemas/payment.schema.js';

export interface PaymentRequester {
  id: number;
  role: Role;
}

export interface PaginatedTransactions {
  data: Transacao[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function toInputJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function mapMethodToJuntos(method: PaymentMethod): JuntosPaymentMethod {
  switch (method) {
    case PaymentMethod.PIX:
      return 'pix';
    case PaymentMethod.CREDIT_CARD:
      return 'card';
    case PaymentMethod.BOLETO:
      return 'boleto';
  }
}

export function mapJuntosStatus(
  status?: JuntosPaymentStatus,
): TransactionStatus {
  switch (status) {
    case 'approved':
      return TransactionStatus.APPROVED;
    case 'declined':
      return TransactionStatus.DECLINED;
    case 'failed':
      return TransactionStatus.FAILED;
    case 'pending':
    default:
      return TransactionStatus.PENDING;
  }
}

export class PaymentService {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly userRepository: IUserRepository,
    private readonly gatewayClient: IJuntosSeFazClient,
  ) {}

  private validateAmountAndPayer(input: CreatePaymentInput): void {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestError(
        'O valor do pagamento (amount) deve ser positivo e maior que zero',
        'INVALID_AMOUNT',
      );
    }

    if (input.pagador?.documento_numero) {
      const { documento_tipo, documento_numero } = input.pagador;
      if (documento_tipo === 'CPF' && documento_numero.length !== 11) {
        throw new BadRequestError(
          'CPF deve conter exatamente 11 dígitos',
          'INVALID_PAYER_DOCUMENT',
        );
      }

      if (documento_tipo === 'CNPJ' && documento_numero.length !== 14) {
        throw new BadRequestError(
          'CNPJ deve conter exatamente 14 dígitos',
          'INVALID_PAYER_DOCUMENT',
        );
      }
    }
  }

  async createPayment(
    usuarioId: number,
    input: CreatePaymentInput,
  ): Promise<Transacao> {
    this.validateAmountAndPayer(input);

    const user = await this.userRepository.findById(usuarioId);
    if (!user || !user.ativo) {
      throw new NotFoundError('Authenticated user not found', 'USER_NOT_FOUND');
    }

    const pendingTransaction = await this.paymentRepository.create({
      pedido_id: input.pedido_id,
      usuario_id: usuarioId,
      gateway: 'JUNTOS_SE_FAZ',
      valor: input.amount,
      metodo_pagamento: input.metodo_pagamento,
      status: TransactionStatus.PENDING,
    });

    const reference = `${input.pedido_id}-${pendingTransaction.id}`;

    try {
      const gatewayResult = await this.gatewayClient.createPayment({
        amount: input.amount,
        currency: input.currency ?? 'BRL',
        method: mapMethodToJuntos(input.metodo_pagamento),
        reference,
        order_id: input.pedido_id,
        description: input.descricao,
        name: input.pagador?.nome ?? user.nome,
        email: input.pagador?.email ?? user.email,
        status: input.desired_status,
      });

      return await this.paymentRepository.updateStatusAndGatewayData(
        pendingTransaction.id,
        {
          gateway_transaction_id: gatewayResult.id,
          status: mapJuntosStatus(gatewayResult.status),
          pix_code: gatewayResult.pix_code,
          dados_resposta: toInputJsonValue(gatewayResult),
        },
      );
    } catch (error) {
      const errorAudit = {
        error: true,
        code: error instanceof AppError ? error.code : 'GATEWAY_ERROR',
        message:
          error instanceof Error ? error.message : 'Unknown gateway failure',
        ...(error instanceof AppError && error.details !== undefined
          ? { details: error.details }
          : {}),
      };

      await this.paymentRepository.updateStatusAndGatewayData(
        pendingTransaction.id,
        {
          status: TransactionStatus.FAILED,
          dados_resposta: toInputJsonValue(errorAudit),
        },
      );

      if (error instanceof AppError) {
        throw error;
      }

      throw new BadGatewayError(
        'Unexpected failure communicating with Juntos Se Faz gateway',
        'GATEWAY_UNAVAILABLE',
      );
    }
  }

  async getPaymentById(
    id: number,
    requester: PaymentRequester,
    refresh = true,
  ): Promise<Transacao> {
    const transaction = await this.paymentRepository.findById(id);
    if (!transaction) {
      throw new NotFoundError('Transaction not found', 'PAYMENT_NOT_FOUND');
    }

    if (
      requester.role !== Role.ADMIN &&
      transaction.usuario_id !== requester.id
    ) {
      throw new ForbiddenError(
        'You do not have permission to access this transaction',
        'FORBIDDEN',
      );
    }

    if (
      refresh &&
      transaction.status === TransactionStatus.PENDING &&
      transaction.gateway_transaction_id
    ) {
      try {
        const syncResult = await this.gatewayClient.getPaymentById(
          transaction.gateway_transaction_id,
        );
        const mappedStatus = mapJuntosStatus(syncResult.status);

        if (
          mappedStatus !== transaction.status ||
          (syncResult.pix_code && syncResult.pix_code !== transaction.pix_code)
        ) {
          const previousAudit =
            typeof transaction.dados_resposta === 'object' &&
            transaction.dados_resposta !== null &&
            !Array.isArray(transaction.dados_resposta)
              ? (transaction.dados_resposta as Record<string, unknown>)
              : {};

          return await this.paymentRepository.updateStatusAndGatewayData(
            transaction.id,
            {
              status: mappedStatus,
              ...(syncResult.pix_code ? { pix_code: syncResult.pix_code } : {}),
              dados_resposta: toInputJsonValue({
                ...previousAudit,
                lastSync: syncResult,
              }),
            },
          );
        }
      } catch {
        // Preserve local transaction state if transient gateway sync fails
      }
    }

    return transaction;
  }

  async listPayments(
    query: ListPaymentsQuery,
    requester: PaymentRequester,
  ): Promise<PaginatedTransactions> {
    const usuarioIdFilter =
      requester.role === Role.ADMIN ? undefined : requester.id;

    const { data, total } = await this.paymentRepository.findAll({
      page: query.page,
      limit: query.limit,
      usuario_id: usuarioIdFilter,
      status: query.status,
      pedido_id: query.pedido_id,
    });

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }
}
