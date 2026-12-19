// Memformat harga kemasan yang tercatat pada nota.
const rupiahFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

export function formatPrice(value) {
  return Number.isFinite(value) ? `Rp ${rupiahFormatter.format(value)}` : '—';
}

export function formatInvoicePrice(invoice) {
  if (!invoice) return 'Belum tercatat';
  const packSize = invoice.packageSize > 1 ? ` · isi ${invoice.packageSize} pcs` : '';
  return `${formatPrice(invoice.price)}/${invoice.unit}${packSize}`;
}
