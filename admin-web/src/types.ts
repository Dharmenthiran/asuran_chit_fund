export interface UserSummary {
  id: number;
  username: string;
  full_name?: string | null;
  phone?: string | null;
  role: 'ADMIN' | 'MEMBER';
  allowed_pages?: string[] | null;
  member_id: number | null;
  is_active: boolean;
  password?: string | null;
}

export interface ChitFund {
  id: number;
  fund_code: string;
  name: string;
  total_value: string;
  member_limit: number;
  duration_months: number;
  start_date: string;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  description: string | null;
  assigned_member_count: number;
  installments_count: number;
}

export interface Installment {
  id?: number;
  month_number: number;
  due_date: string | null;
  installment_amount: string;
  discount_amount: string | null;
  prize_amount: string | null;
}

export interface Member {
  id: number;
  member_code: string;
  full_name: string;
  phone: string;
  email: string | null;
  address: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  username: string | null;
  password?: string | null;
  has_login?: boolean;
  assigned_funds?: Array<{
    fund_id: number;
    fund_code: string;
    fund_name: string;
  }>;
}

export interface Payment {
  id: number;
  receipt_number: string;
  fund_id: number;
  fund_name: string | null;
  member_id: number;
  member_name: string | null;
  installment_id: number;
  month_number: number | null;
  payment_date: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  reference_number: string | null;
  status: 'CONFIRMED' | 'REVERSED';
  reversal_reason: string | null;
  notes: string | null;
  received_by_user_id?: number | null;
  received_by?: string | null;
  signature_data?: string | null;
  proof_photo_data?: string | null;
  receipt_pdf_url?: string | null;
  created_at: string;
}

