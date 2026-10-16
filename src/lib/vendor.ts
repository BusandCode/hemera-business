// src/lib/vendor.ts
import { supabase } from './supabase';

export type VendorCategory = 'echop' | 'ewash';
export type VendorStatus = 'pending' | 'active' | 'suspended' | 'rejected';

export type Vendor = {
  id: string;
  user_id: string;
  business_name: string;
  category: VendorCategory;
  business_phone: string | null;
  business_email: string | null;
  address: string | null;
  state: string | null;
  lga: string | null;
  logo_url: string | null;
  accepting_orders: boolean;
  status: VendorStatus;
  rejection_reason: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BankAccount = {
  id: string;
  vendor_id: string;
  bank_name: string;
  bank_code: string;
  account_name: string;
  account_number: string;
  is_default: boolean;
  created_at: string;
};

const VENDOR_COLUMNS =
  'id, user_id, business_name, category, business_phone, business_email, address, state, lga, logo_url, accepting_orders, status, rejection_reason, approved_at, created_at, updated_at';

export async function getMyVendor(): Promise<Vendor | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase
    .from('vendors')
    .select(VENDOR_COLUMNS)
    .eq('user_id', session.user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Vendor | null) ?? null;
}

export type CreateVendorInput = {
  businessName: string;
  category: VendorCategory;
  businessPhone?: string;
  businessEmail?: string;
  address?: string;
  state?: string;
  lga?: string;
};

export async function createVendor(input: CreateVendorInput): Promise<Vendor> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('You must be signed in.');

  const { data, error } = await supabase
    .from('vendors')
    .insert({
      user_id: session.user.id,
      business_name: input.businessName.trim(),
      category: input.category,
      business_phone: input.businessPhone?.trim() || '',
      business_email: input.businessEmail?.trim().toLowerCase() || '',
      address: input.address?.trim() || '',
      state: input.state?.trim() || '',
      lga: input.lga?.trim() || '',
      status: 'pending',
      accepting_orders: input.category === 'ewash',
    })
    .select(VENDOR_COLUMNS)
    .single();

  if (error) throw new Error(error.message);
  return data as Vendor;
}

export type UpdateVendorInput = Partial<
  Pick<
    Vendor,
    | 'business_name'
    | 'business_phone'
    | 'business_email'
    | 'address'
    | 'state'
    | 'lga'
    | 'logo_url'
    | 'accepting_orders'
  >
>;

export async function updateVendor(id: string, patch: UpdateVendorInput): Promise<void> {
  const { error } = await supabase.from('vendors').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function setAcceptingOrders(vendorId: string, accepting: boolean): Promise<void> {
  const { error } = await supabase
    .from('vendors')
    .update({ accepting_orders: accepting })
    .eq('id', vendorId);
  if (error) throw new Error(error.message);
}

const BANK_COLUMNS =
  'id, vendor_id, bank_name, bank_code, account_name, account_number, is_default, created_at';

export async function listMyBankAccounts(vendorId: string): Promise<BankAccount[]> {
  const { data, error } = await supabase
    .from('vendor_bank_accounts')
    .select(BANK_COLUMNS)
    .eq('vendor_id', vendorId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as BankAccount[];
}

export type AddBankAccountInput = {
  vendorId: string;
  bankName: string;
  bankCode: string;
  accountName: string;
  accountNumber: string;
};

export async function addBankAccount(input: AddBankAccountInput): Promise<BankAccount> {
  await supabase
    .from('vendor_bank_accounts')
    .update({ is_default: false })
    .eq('vendor_id', input.vendorId)
    .eq('is_default', true);

  const { data, error } = await supabase
    .from('vendor_bank_accounts')
    .insert({
      vendor_id: input.vendorId,
      bank_name: input.bankName,
      bank_code: input.bankCode,
      account_name: input.accountName.trim(),
      account_number: input.accountNumber,
      is_default: true,
    })
    .select(BANK_COLUMNS)
    .single();

  if (error) throw new Error(error.message);
  return data as BankAccount;
}

export async function deleteBankAccount(id: string): Promise<void> {
  const { error } = await supabase.from('vendor_bank_accounts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export function maskAccountNumber(n: string): string {
  return `•••• ${n.slice(-4)}`;
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString()}`;
}
