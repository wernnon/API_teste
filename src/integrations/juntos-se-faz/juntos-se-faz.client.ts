import { env } from '../../config/env.js';
import {
  BadGatewayError,
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../errors/AppError.js';
import type {
  CreateJuntosPaymentInput,
  JuntosApiErrorResponse,
  JuntosPaymentResponse,
} from './juntos-se-faz.types.js';

export interface JuntosSeFazClientConfig {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
}

export interface IJuntosSeFazClient {
  createPayment(
    data: CreateJuntosPaymentInput,
  ): Promise<JuntosPaymentResponse>;
  getPaymentById(id: string): Promise<JuntosPaymentResponse>;
  createPix(
    data: Omit<CreateJuntosPaymentInput, 'method'>,
  ): Promise<JuntosPaymentResponse>;
}

function isJuntosErrorBody(value: unknown): value is JuntosApiErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof (value as { error: unknown }).error === 'string'
  );
}

export class JuntosSeFazClient implements IJuntosSeFazClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(config: JuntosSeFazClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? env.JUNTOS_SE_FAZ_API_URL).replace(
      /\/+$/,
      '',
    );
    this.token = config.token ?? env.JUNTOS_SE_FAZ_TOKEN;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  async createPayment(
    data: CreateJuntosPaymentInput,
  ): Promise<JuntosPaymentResponse> {
    return this.request<JuntosPaymentResponse>('/payments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createPix(
    data: Omit<CreateJuntosPaymentInput, 'method'>,
  ): Promise<JuntosPaymentResponse> {
    return this.request<JuntosPaymentResponse>('/pix', {
      method: 'POST',
      body: JSON.stringify({ ...data, method: 'pix' }),
    });
  }

  async getPaymentById(id: string): Promise<JuntosPaymentResponse> {
    return this.request<JuntosPaymentResponse>(
      `/payments/${encodeURIComponent(id)}`,
      {
        method: 'GET',
      },
    );
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'Unknown network failure';
      throw new BadGatewayError(
        `Failed to communicate with Juntos Se Faz gateway: ${reason}`,
        'GATEWAY_UNAVAILABLE',
      );
    }

    let parsedBody: unknown = null;
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }

    if (!response.ok) {
      const apiError = isJuntosErrorBody(parsedBody)
        ? parsedBody.error
        : 'request_error';

      switch (response.status) {
        case 401:
          throw new UnauthorizedError(
            'Juntos Se Faz authentication failed: invalid or missing bearer token',
            apiError,
            { httpStatus: 401, response: parsedBody },
          );
        case 404:
          throw new NotFoundError(
            'Juntos Se Faz gateway resource or endpoint not found',
            apiError,
            { httpStatus: 404, response: parsedBody },
          );
        case 422:
          throw new UnprocessableEntityError(
            'Juntos Se Faz rejected payment payload (invalid amount or parameters)',
            apiError,
            { httpStatus: 422, response: parsedBody },
          );
        case 503:
          throw new ServiceUnavailableError(
            'Juntos Se Faz sandbox environment is temporarily unavailable',
            apiError,
            { httpStatus: 503, response: parsedBody },
          );
        default:
          if (response.status >= 400 && response.status < 500) {
            throw new BadRequestError(
              'Juntos Se Faz rejected the request',
              apiError,
              { httpStatus: response.status, response: parsedBody },
            );
          }

          throw new BadGatewayError(
            'Juntos Se Faz gateway returned an unexpected upstream error',
            apiError,
            { httpStatus: response.status, response: parsedBody },
          );
      }
    }

    if (typeof parsedBody !== 'object' || parsedBody === null) {
      throw new BadGatewayError(
        'Invalid JSON response received from Juntos Se Faz gateway',
        'GATEWAY_INVALID_RESPONSE',
      );
    }

    return parsedBody as T;
  }
}
