import { Prisma, Role, type Transacao } from '@prisma/client';
import {
  AppError,
  BadGatewayError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../errors/AppError.js';
import type { IPaymentGatewayClient } from '../integrations/payment-gateway.client.js';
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

function toInputJsonValue(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export class PaymentService {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly userRepository: IUserRepository,
    private readonly gatewayClient: IPaymentGatewayClient,
  ) {}

  private validateOrderAndPayer(input: CreatePaymentInput): void {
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

  async createPayment(
    usuarioId: number,
    input: CreatePaymentInput,
  ): Promise<Transacao> {
    this.validateOrderAndPayer(input);

    const user = await this.userRepository.findById(usuarioId);
    if (!user || !user.ativo) {
      throw new NotFoundError('Authenticated user not found', 'USER_NOT_FOUND');
    }

    const pendingTransaction = await this.paymentRepository.create({
      pedido_id: input.pedido_id,
      usuario_id: usuarioId,
      gateway: input.gateway,
      valor: input.valor,
      metodo_pagamento: input.metodo_pagamento,
      status: 'PENDING',
    });

    const outTradeNo = `${input.pedido_id}-${pendingTransaction.id}`;

    try {
      const gatewayResult = await this.gatewayClient.createPayment({
        gateway: input.gateway,
        outTradeNo,
        amountCents: input.valor,
        method: input.metodo_pagamento,
        description: input.descricao,
        buyerId: String(usuarioId),
        customer: {
          name: input.pagador.nome,
          email: input.pagador.email,
          phone: input.pagador.telefone,
          documentType: input.pagador.documento_tipo,
          documentNumber: input.pagador.documento_numero,
        },
      });

      const auditData: Record<string, unknown> = {
        gatewayResponse: gatewayResult.rawResponse,
        ...(gatewayResult.qrCode ? { qr_code: gatewayResult.qrCode } : {}),
        ...(gatewayResult.digitableLine
          ? { digitable_line: gatewayResult.digitableLine }
          : {}),
        ...(gatewayResult.checkoutUrl
          ? { checkout_url: gatewayResult.checkoutUrl }
          : {}),
      };

      return await this.paymentRepository.updateStatusAndGatewayData(
        pendingTransaction.id,
        {
          gateway_transaction_id: gatewayResult.gatewayTransactionId,
          status: gatewayResult.status,
          dados_resposta: toInputJsonValue(auditData),
        },
      );
    } catch (error) {
      const errorAudit: Record<string, unknown> = {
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
          status: 'FAILED',
          dados_resposta: toInputJsonValue(errorAudit),
        },
      );

      if (error instanceof AppError) {
        throw error;
      }

      throw new BadGatewayError(
        'Unexpected failure communicating with payment gateway',
        'GATEWAY_UNAVAILABLE',
      );
    }
  }

  async getPaymentById(
    id: number,
    requester: PaymentRequester,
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
      transaction.status === 'PENDING' &&
      transaction.gateway_transaction_id
    ) {
      try {
        const outTradeNo = `${transaction.pedido_id}-${transaction.id}`;
        const syncResult = await this.gatewayClient.queryPayment(
          transaction.gateway_transaction_id,
          outTradeNo,
        );

        if (syncResult.status !== transaction.status) {
          const previousAudit =
            typeof transaction.dados_resposta === 'object' &&
            transaction.dados_resposta !== null &&
            !Array.isArray(transaction.dados_resposta)
              ? (transaction.dados_resposta as Record<string, unknown>)
              : {};

          return await this.paymentRepository.updateStatusAndGatewayData(
            transaction.id,
            {
              status: syncResult.status,
              dados_resposta: toInputJsonValue({
                ...previousAudit,
                lastSync: syncResult.rawResponse,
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
