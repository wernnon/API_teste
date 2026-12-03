export type JuntosPaymentMethod = 'pix' | 'card' | 'boleto';

export type JuntosPaymentStatus =
  | 'pending'
  | 'approved'
  | 'declined'
  | 'failed';

export interface CreateJuntosPaymentInput {
  amount: number;
  currency?: 'BRL';
  reference?: string;
  description?: string;
  name?: string;
  email?: string;
  order_id?: string;
  method: JuntosPaymentMethod;
  status?: JuntosPaymentStatus;
}

export interface JuntosPaymentResponse {
  id: string;
  type: string;
  amount: number;
  currency: string;
  reference?: string;
  method: string;
  status: JuntosPaymentStatus;
  environment: string;
  simulated: boolean;
  created_at: string;
  pix_code?: string;
}

export interface JuntosApiErrorResponse {
  error:
    | 'invalid_token'
    | 'invalid_amount'
    | 'sandbox_unavailable'
    | 'endpoint_not_found'
    | 'request_error';
}
