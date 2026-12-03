import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { WebhookController } from '../controllers/webhook.controller.js';
import { prisma } from '../prisma.js';
import { PaymentRepository } from '../repositories/payment.repository.js';
import { errorResponseSchema } from '../schemas/user.schema.js';
import {
  paymentWebhookBodySchema,
  paymentWebhookResponseSchema,
} from '../schemas/webhook.schema.js';
import { WebhookService } from '../services/webhook.service.js';

export interface WebhookRoutesOptions {
  webhookService?: WebhookService;
}

export async function webhookRoutes(
  app: FastifyInstance,
  options: WebhookRoutesOptions,
): Promise<void> {
  const webhookService =
    options.webhookService ?? new WebhookService(new PaymentRepository(prisma));
  const controller = new WebhookController(webhookService);
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/api/webhooks/payment',
    {
      schema: {
        tags: ['Webhooks'],
        summary: 'Recebe notificações assíncronas de pagamento',
        description:
          'Processa eventos do gateway (APPROVED, DECLINED, FAILED, REFUNDED) com controle de idempotência e atualização atômica.',
        body: paymentWebhookBodySchema,
        response: {
          200: paymentWebhookResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          500: errorResponseSchema,
        },
      },
    },
    controller.handlePaymentNotification,
  );
}
