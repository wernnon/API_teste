import type { PaymentGateway, PaymentMethod, TransactionStatus } from '@prisma/client';
import {
  BadGatewayError,
  UnprocessableEntityError,
} from '../errors/AppError.js';

export interface GatewayCustomerData {
  name: string;
  email: string;
  phone: string;
  documentType: 'CPF' | 'CNPJ';
  documentNumber: string;
}

export interface GatewayCreatePaymentInput {
  gateway: PaymentGateway;
  outTradeNo: string;
  amountCents: number;
  method: PaymentMethod;
  description: string;
  buyerId: string;
  customer: GatewayCustomerData;
}

export interface GatewayPaymentResponse {
  gatewayTransactionId: string;
  status: TransactionStatus;
  qrCode?: string;
  qrCodeUrl?: string;
  digitableLine?: string;
  checkoutUrl?: string;
  rawResponse: Record<string, unknown>;
}

export interface GatewayQueryResponse {
  gatewayTransactionId: string;
  status: TransactionStatus;
  rawResponse: Record<string, unknown>;
}

export interface IPaymentGatewayClient {
  createPayment(
    input: GatewayCreatePaymentInput,
  ): Promise<GatewayPaymentResponse>;
  queryPayment(
    gatewayTransactionId: string,
    outTradeNo: string,
  ): Promise<GatewayQueryResponse>;
}

export interface PagsmileClientConfig {
  baseUrl?: string;
  appId?: string;
  securityKey?: string;
  notifyUrl?: string;
  simulationMode?: boolean;
  timeoutMs?: number;
}

interface PagsmileApiResponse {
  code?: string;
  msg?: string;
  sub_code?: string;
  sub_msg?: string;
  trade_no?: string;
  out_trade_no?: string;
  trade_status?: string;
  web_url?: string;
  qr_code?: string;
  pix_code?: string;
  barcode?: string;
  digitable_line?: string;
  [key: string]: unknown;
}

function formatPagsmileTimestamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export function mapPagsmileStatus(tradeStatus?: string): TransactionStatus {
  switch (tradeStatus?.toUpperCase()) {
    case 'SUCCESS':
    case 'PAID':
      return 'PAID';
    case 'REFUNDED':
      return 'REFUNDED';
    case 'EXPIRED':
    case 'CANCEL':
    case 'CANCELED':
    case 'REFUSED':
    case 'REFUSE_FAILED':
    case 'FAILED':
      return 'FAILED';
    case 'INITIAL':
    case 'PROCESSING':
    default:
      return 'PENDING';
  }
}

export class PagsmileGatewayClient implements IPaymentGatewayClient {
  private readonly baseUrl: string;
  private readonly appId: string;
  private readonly securityKey: string;
  private readonly notifyUrl: string;
  private readonly simulationMode: boolean;
  private readonly timeoutMs: number;

  constructor(config: PagsmileClientConfig = {}) {
    this.baseUrl = (
      config.baseUrl ??
      process.env.PAGSMILE_BASE_URL ??
      'https://gateway-test.pagsmile.com'
    ).replace(/\/+$/, '');
    this.appId = config.appId ?? process.env.PAGSMILE_APP_ID ?? '';
    this.securityKey =
      config.securityKey ?? process.env.PAGSMILE_SECURITY_KEY ?? '';
    this.notifyUrl =
      config.notifyUrl ??
      process.env.PAGSMILE_NOTIFY_URL ??
      'http://localhost:3333/api/webhooks/payment';
    this.simulationMode =
      config.simulationMode ??
      process.env.PAGSMILE_SANDBOX_SIMULATION === 'true';
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  private getAuthHeader(): string {
    const credentials = `${this.appId}:${this.securityKey}`;
    return `Basic ${Buffer.from(credentials, 'utf8').toString('base64')}`;
  }

  private isInvalidCredentialSimulation(): boolean {
    return (
      this.appId.toLowerCase().includes('invalid') ||
      this.securityKey.toLowerCase().includes('invalid')
    );
  }

  private simulateCreateResponse(
    input: GatewayCreatePaymentInput,
  ): GatewayPaymentResponse {
    const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const tradeNo = `PS_SANDBOX_${suffix}`;
    const amountBrl = (input.amountCents / 100).toFixed(2);

    const methodExtras: Record<string, unknown> = {};
    let qrCode: string | undefined;
    let digitableLine: string | undefined;

    if (input.method === 'PIX') {
      qrCode = `00020126580014BR.GOV.BCB.PIX0136${tradeNo}520400005303986540${amountBrl.length}${amountBrl}5802BR5913PAGSMILE_TEST6009SAO_PAULO6304ABCD`;
      methodExtras.qr_code = qrCode;
    } else if (input.method === 'BOLETO') {
      digitableLine = `34191.79001 01043.510047 91020.150008 1 ${suffix.slice(-14).padStart(14, '0')}`;
      methodExtras.digitable_line = digitableLine;
    }

    const rawResponse: Record<string, unknown> = {
      simulated: true,
      code: '10000',
      msg: 'Success',
      trade_no: tradeNo,
      out_trade_no: input.outTradeNo,
      trade_status: 'INITIAL',
      order_amount: amountBrl,
      order_currency: 'BRL',
      method: input.method,
      ...methodExtras,
    };

    return {
      gatewayTransactionId: tradeNo,
      status: 'PENDING',
      qrCode,
      digitableLine,
      rawResponse,
    };
  }

  async createPayment(
    input: GatewayCreatePaymentInput,
  ): Promise<GatewayPaymentResponse> {
    if (this.simulationMode && !this.isInvalidCredentialSimulation()) {
      return this.simulateCreateResponse(input);
    }

    if (!this.appId || !this.securityKey) {
      throw new BadGatewayError(
        'Payment gateway credentials are not configured',
        'GATEWAY_NOT_CONFIGURED',
      );
    }

    const payload = {
      app_id: this.appId,
      method: input.method,
      out_trade_no: input.outTradeNo,
      order_amount: (input.amountCents / 100).toFixed(2),
      order_currency: 'BRL',
      subject: input.description,
      notify_url: this.notifyUrl,
      timestamp: formatPagsmileTimestamp(new Date()),
      buyer_id: input.buyerId,
      customer: {
        name: input.customer.name,
        email: input.customer.email,
        phone: input.customer.phone,
        identify: {
          type: input.customer.documentType,
          number: input.customer.documentNumber,
        },
      },
    };

    const data = await this.postJson<PagsmileApiResponse>(
      '/trade/pay',
      payload,
    );

    if (data.code && data.code !== '10000') {
      throw new UnprocessableEntityError(
        data.sub_msg ?? data.msg ?? 'Payment rejected by gateway',
        'GATEWAY_PAYMENT_REJECTED',
        { gatewayCode: data.code, subCode: data.sub_code },
      );
    }

    const gatewayTransactionId = data.trade_no ?? data.out_trade_no;
    if (!gatewayTransactionId) {
      throw new BadGatewayError(
        'Gateway response did not include a transaction identifier',
        'GATEWAY_INVALID_RESPONSE',
        data,
      );
    }

    return {
      gatewayTransactionId,
      status: mapPagsmileStatus(data.trade_status),
      qrCode: data.qr_code ?? data.pix_code,
      digitableLine: data.digitable_line ?? data.barcode,
      checkoutUrl: data.web_url,
      rawResponse: data,
    };
  }

  async queryPayment(
    gatewayTransactionId: string,
    outTradeNo: string,
  ): Promise<GatewayQueryResponse> {
    if (this.simulationMode && !this.isInvalidCredentialSimulation()) {
      return {
        gatewayTransactionId,
        status: 'PENDING',
        rawResponse: {
          simulated: true,
          code: '10000',
          trade_no: gatewayTransactionId,
          out_trade_no: outTradeNo,
          trade_status: 'PROCESSING',
        },
      };
    }

    if (!this.appId || !this.securityKey) {
      throw new BadGatewayError(
        'Payment gateway credentials are not configured',
        'GATEWAY_NOT_CONFIGURED',
      );
    }

    const payload = {
      app_id: this.appId,
      trade_no: gatewayTransactionId,
      out_trade_no: outTradeNo,
      timestamp: formatPagsmileTimestamp(new Date()),
    };

    const data = await this.postJson<PagsmileApiResponse>(
      '/trade/query',
      payload,
    );

    if (data.code && data.code !== '10000') {
      throw new BadGatewayError(
        data.sub_msg ?? data.msg ?? 'Failed to query gateway transaction',
        'GATEWAY_QUERY_FAILED',
        { gatewayCode: data.code, subCode: data.sub_code },
      );
    }

    return {
      gatewayTransactionId: data.trade_no ?? gatewayTransactionId,
      status: mapPagsmileStatus(data.trade_status),
      rawResponse: data,
    };
  }

  private async postJson<T extends Record<string, unknown>>(
    path: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          Authorization: this.getAuthHeader(),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'Unknown network failure';
      throw new BadGatewayError(
        `Failed to communicate with payment gateway: ${reason}`,
        'GATEWAY_UNAVAILABLE',
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new BadGatewayError(
          'Payment gateway authentication failed',
          'GATEWAY_AUTH_ERROR',
          { httpStatus: response.status, response: parsedBody },
        );
      }

      if (response.status >= 400 && response.status < 500) {
        throw new UnprocessableEntityError(
          'Payment rejected by gateway',
          'GATEWAY_PAYMENT_REJECTED',
          { httpStatus: response.status, response: parsedBody },
        );
      }

      throw new BadGatewayError(
        'Payment gateway returned an upstream error',
        'GATEWAY_UPSTREAM_ERROR',
        { httpStatus: response.status, response: parsedBody },
      );
    }

    if (typeof parsedBody !== 'object' || parsedBody === null) {
      throw new BadGatewayError(
        'Invalid JSON response received from payment gateway',
        'GATEWAY_INVALID_RESPONSE',
      );
    }

    return parsedBody as T;
  }
}
