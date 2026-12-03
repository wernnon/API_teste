import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  CreatePaymentInput,
  GetPaymentQuery,
  ListPaymentsQuery,
  PaymentIdParam,
} from '../schemas/payment.schema.js';
import type { PaymentService } from '../services/payment.service.js';

export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  create = async (
    request: FastifyRequest<{ Body: CreatePaymentInput }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const transaction = await this.paymentService.createPayment(
      request.user.sub,
      request.body,
    );
    await reply.status(201).send(transaction);
  };

  getById = async (
    request: FastifyRequest<{
      Params: PaymentIdParam;
      Querystring: GetPaymentQuery;
    }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const transaction = await this.paymentService.getPaymentById(
      request.params.id,
      {
        id: request.user.sub,
        role: request.user.role,
      },
      request.query.refresh,
    );
    await reply.status(200).send(transaction);
  };

  list = async (
    request: FastifyRequest<{ Querystring: ListPaymentsQuery }>,
    reply: FastifyReply,
  ): Promise<void> => {
    const result = await this.paymentService.listPayments(request.query, {
      id: request.user.sub,
      role: request.user.role,
    });
    await reply.status(200).send(result);
  };
}
