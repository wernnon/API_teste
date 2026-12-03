import { Prisma, TransactionStatus } from '@prisma/client';
import { NotFoundError } from '../errors/AppError.js';
import type { IPaymentRepository } from '../repositories/payment.repository.js';
import type {
  PaymentWebhookInput,
  PaymentWebhookResponse,
} from '../schemas/webhook.schema.js';

function parseAuditRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function getProcessedEventIds(audit: Record<string, unknown>): string[] {
  const raw = audit.processed_webhook_events;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

function isTerminalOrConflictingTransition(
  currentStatus: TransactionStatus,
  targetStatus: TransactionStatus,
): boolean {
  if (currentStatus === targetStatus) {
    return true;
  }

  if (currentStatus === TransactionStatus.REFUNDED) {
    return true;
  }

  if (
    currentStatus === TransactionStatus.APPROVED &&
    (targetStatus === TransactionStatus.DECLINED ||
      targetStatus === TransactionStatus.FAILED)
  ) {
    return true;
  }

  return false;
}

export class WebhookService {
  constructor(private readonly paymentRepository: IPaymentRepository) {}

  async processPaymentNotification(
    input: PaymentWebhookInput,
  ): Promise<PaymentWebhookResponse> {
    const transaction = await this.paymentRepository.findByGatewayId(
      input.gateway_transaction_id,
    );

    if (!transaction) {
      throw new NotFoundError(
        'Transaction not found for gateway_transaction_id',
        'PAYMENT_NOT_FOUND',
      );
    }

    const existingAudit = parseAuditRecord(transaction.dados_resposta);
    const processedEventIds = getProcessedEventIds(existingAudit);

    if (input.event_id && processedEventIds.includes(input.event_id)) {
      return {
        received: true,
        idempotent: true,
        transactionId: transaction.id,
        status: transaction.status,
      };
    }

    if (isTerminalOrConflictingTransition(transaction.status, input.status)) {
      return {
        received: true,
        idempotent: true,
        transactionId: transaction.id,
        status: transaction.status,
      };
    }

    const updatedEvents = input.event_id
      ? [...processedEventIds, input.event_id]
      : processedEventIds;

    const nextAudit = JSON.parse(
      JSON.stringify({
        ...existingAudit,
        processed_webhook_events: updatedEvents,
        last_webhook: {
          status: input.status,
          event_id: input.event_id ?? null,
          paid_at: input.paid_at ?? null,
          metadata: input.metadata ?? null,
          received_at: new Date().toISOString(),
        },
      }),
    ) as Prisma.InputJsonValue;

    const { updated, transaction: persisted } =
      await this.paymentRepository.updateStatusIfCurrent(
        transaction.id,
        transaction.status,
        input.status,
        nextAudit,
      );

    return {
      received: true,
      idempotent: !updated,
      transactionId: persisted.id,
      status: persisted.status,
    };
  }
}
