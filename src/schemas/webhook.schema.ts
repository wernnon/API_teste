import { TransactionStatus } from '@prisma/client';
import { z } from 'zod';

export const webhookStatusSchema = z.enum([
  TransactionStatus.APPROVED,
  TransactionStatus.DECLINED,
  TransactionStatus.FAILED,
  TransactionStatus.REFUNDED,
]);

export const paymentWebhookBodySchema = z
  .object({
    gateway_transaction_id: z
      .string()
      .trim()
      .min(1, 'gateway_transaction_id é obrigatório'),
    status: webhookStatusSchema,
    event_id: z.string().trim().min(1).max(128).optional(),
    paid_at: z.string().datetime().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .meta({
    example: {
      gateway_transaction_id: 'payments_0123456789abcdef',
      status: 'APPROVED',
      event_id: 'evt-juntosefaz-001',
      paid_at: '2026-12-03T15:30:00.000Z',
    },
  });

export const paymentWebhookResponseSchema = z
  .object({
    received: z.literal(true),
    idempotent: z.boolean(),
    transactionId: z.number().int(),
    status: z.nativeEnum(TransactionStatus),
  })
  .meta({
    example: {
      received: true,
      idempotent: false,
      transactionId: 1,
      status: 'APPROVED',
    },
  });

export type PaymentWebhookInput = z.infer<typeof paymentWebhookBodySchema>;
export type PaymentWebhookResponse = z.infer<typeof paymentWebhookResponseSchema>;
