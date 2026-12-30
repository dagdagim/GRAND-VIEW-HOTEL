/** Exact amount in birr, for bills and payments: "ETB 1,250.50". */
export const birr = (amount?: number | null): string =>
  `${(amount || 0) < 0 ? '− ' : ''}ETB ${Math.abs(amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** Ways to pay at the desk. Chapa is separate, because Chapa itself confirms the payment. */
export const DESK_PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CREDIT_CARD', label: 'Card' },
  { value: 'TELEBIRR', label: 'Telebirr' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' }
];
