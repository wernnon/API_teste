import type { FastifyReply, FastifyRequest } from 'fastify';
import { UnauthorizedError } from '../errors/AppError.js';
import type { PaymentWebhookInput } from '../schemas/webhook.schema.js';
import type { WebhookService } from '../services/webhook.service.js';

export class WebhookController {
  constructor(private readonly webhookService: WebhookService) {}

  handlePaymentNotification = async (
    request: FastifyRequest<{ Body: PaymentWebhookInput }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const expectedSecret = process.env.WEBHOOK_SECRET;
    if (expectedSecret) {
      const providedSecret = request.headers['x-webhook-secret'];
      if (providedSecret !== expectedSecret) {
        throw new UnauthorizedError(
          'Invalid webhook signature/secret',
          'INVALID_WEBHOOK_SECRET',
        );
      }
    }

    const result = await this.webhookService.processPaymentNotification(
      request.body,
    );
    await reply.status(200).send(result);
  };
}
