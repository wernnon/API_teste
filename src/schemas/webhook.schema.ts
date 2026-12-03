import { TransactionStatus } from '@prisma/client';
import { z } from 'zod';

export const webhookStatusSchema = z.enum([
  TransactionStatus.PAID,
  TransactionStatus.FAILED,
  TransactionStatus.REFUNDED,
]);

export const paymentWebhookBodySchema = z.object({
  gateway_transaction_id: z
    .string()
    .trim()
    .min(1, 'gateway_transaction_id é obrigatório'),
  status: webhookStatusSchema,
  event_id: z.string().trim().min(1).max(128).optional(),
  paid_at: z.string().datetime().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const paymentWebhookResponseSchema = z.object({
  received: z.literal(true),
  idempotent: z.boolean(),
  transactionId: z.number().int(),
  status: z.nativeEnum(TransactionStatus),
});

export type PaymentWebhookInput = z.infer<typeof paymentWebhookBodySchema>;
export type PaymentWebhookResponse = z.infer<typeof paymentWebhookResponseSchema>;
