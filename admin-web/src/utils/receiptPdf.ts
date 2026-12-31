import { jsPDF } from 'jspdf';
import { formatINR, getApiBase } from '../api';

export interface ReceiptPayload {
  receipt_number: string;
  payment_date: string;
  created_at?: string;
  member_name: string;
  member_phone?: string | null;
  admin_phone?: string | null;
  category_label: string; // e.g. "Fund: ASURAN-50K-10M (Month 1)" or "Collection Payment"
  amount: string;
  payment_method: string;
  reference_number?: string | null;
  notes?: string | null;
  remaining_amount?: string | null;
  received_by?: string | null;
  signature_data?: string | null;
  proof_photo_data?: string | null;
  receipt_pdf_url?: string | null;
}

let _cachedLogoDataUrl: string | null = null;
let _logoLoadAttempted = false;

async function getLogoDataUrl(): Promise<string | null> {
  if (_logoLoadAttempted) return _cachedLogoDataUrl;
  _logoLoadAttempted = true;
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    _cachedLogoDataUrl = dataUrl;
    return _cachedLogoDataUrl;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined') {
  void getLogoDataUrl();
}

export function formatISTDate(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : dateStr;
}

export function formatISTTime(isoStr?: string): string {
  if (!isoStr) return '';
  try {
    const trimmed = isoStr.trim();
    // Turso/SQLite may return naive UTC strings without trailing 'Z' or offset; treat naive timestamps as UTC
    const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
    const utcStr = hasTz ? trimmed : `${trimmed}Z`;
    return (
      new Date(utcStr).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }) + ' IST'
    );
  } catch {
    return '';
  }
}

export function buildReceiptPdfDoc(data: ReceiptPayload, logoDataUrl: string | null = _cachedLogoDataUrl): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 36;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', 34, 24, 42, 42);
    } catch {
      // ignore if image fails to decode
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('ASURAN CHITS PRIVATE LIMITED', logoDataUrl ? pageW / 2 + 16 : pageW / 2, y, { align: 'center' });
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100);
  doc.text('OFFICIAL PAYMENT RECEIPT', logoDataUrl ? pageW / 2 + 16 : pageW / 2, y, { align: 'center' });
  doc.setTextColor(0);
  y += 22;

  doc.setDrawColor(200);
  doc.line(32, y, pageW - 32, y);
  y += 20;

  const dateIn = formatISTDate(data.payment_date);
  const timeStr = formatISTTime(data.created_at);

  const rows: Array<[string, string]> = [
    ['Receipt No', data.receipt_number],
    ['Date & Time', `${dateIn}${timeStr ? '  ' + timeStr : ''}`],
    ['Member', data.member_name],
    ['Mobile', data.member_phone || '—'],
    ['Details', data.category_label],
    ['Method', data.payment_method],
    ['Amount Paid', formatINR(data.amount)],
  ];
  if (data.remaining_amount !== undefined && data.remaining_amount !== null) {
    rows.push(['Remaining Balance', formatINR(data.remaining_amount)]);
  }
  if (data.reference_number) rows.push(['Reference', data.reference_number]);
  if (data.notes) rows.push(['Notes', data.notes]);
  if (data.received_by) rows.push(['Received By', data.received_by]);

  doc.setFontSize(10.5);
  for (const [label, val] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, 36, y);
    doc.setFont('helvetica', 'normal');
    const wrapped = doc.splitTextToSize(val, pageW - 165);
    doc.text(wrapped, 130, y);
    y += Math.max(18, wrapped.length * 14 + 4);
  }

  y += 8;
  doc.setDrawColor(220);
  doc.line(32, y, pageW - 32, y);
  y += 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Receiver Signature:', 36, y);
  y += 8;

  if (data.signature_data) {
    try {
      doc.addImage(data.signature_data, 'PNG', 36, y, 150, 50);
    } catch {
      doc.setFont('helvetica', 'italic');
      doc.text('(Signature attached)', 36, y + 16);
    }
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(130);
    doc.text('— Not signed —', 36, y + 16);
    doc.setTextColor(0);
  }

  if (data.proof_photo_data) {
    try {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Payment Proof Photo:', pageW / 2 + 12, y - 8);
      doc.addImage(data.proof_photo_data, 'JPEG', pageW / 2 + 12, y, 120, 62);
    } catch {
      // ignore invalid image
    }
  }
  y += 66;

  doc.setFontSize(8.5);
  doc.setTextColor(120);
  doc.text('Generated by Asuran Chit Fund Management Portal', pageW / 2, y + 18, { align: 'center' });
  doc.setTextColor(0);

  return doc;
}

function safePdfName(name: string): string {
  return (name || 'Member').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Member';
}

export async function downloadPaymentReceiptPdf(data: ReceiptPayload): Promise<void> {
  const logo = await getLogoDataUrl();
  const doc = buildReceiptPdfDoc(data, logo);
  doc.save(`${safePdfName(data.member_name)}_${data.receipt_number}.pdf`);
}

export function to10Digits(raw?: string | null): string {
  const d = (raw ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
}

export function buildWhatsAppHref(data: ReceiptPayload, rawPhone?: string | null): string | null {
  const phone10 = to10Digits(rawPhone);
  if (!phone10) return null;
  return `https://wa.me/91${phone10}?text=${encodeURIComponent(buildReceiptSummaryText(data))}`;
}

export function buildSmsHref(data: ReceiptPayload, rawPhone?: string | null): string | null {
  const phone10 = to10Digits(rawPhone);
  if (!phone10) return null;
  return `sms:+91${phone10}?body=${encodeURIComponent(buildReceiptSummaryText(data))}`;
}

export function buildReceiptSummaryText(data: ReceiptPayload): string {
  const fullPdfUrl = data.receipt_pdf_url
    ? (data.receipt_pdf_url.startsWith('http') ? data.receipt_pdf_url : `${getApiBase()}${data.receipt_pdf_url}`)
    : null;
  return [
    '*Asuran Chits Private Limited — Payment Receipt*',
    `Receipt: ${data.receipt_number}`,
    `Member: ${data.member_name}`,
    `Details: ${data.category_label}`,
    `Amount Paid: ${formatINR(data.amount)} (${data.payment_method})`,
    data.remaining_amount !== undefined && data.remaining_amount !== null
      ? `Remaining Balance: ${formatINR(data.remaining_amount)}`
      : null,
    `Date & Time: ${formatISTDate(data.payment_date)}${data.created_at ? ' ' + formatISTTime(data.created_at) : ''}`,
    data.received_by ? `Received By: ${data.received_by}` : null,
    fullPdfUrl ? `Receipt PDF: ${fullPdfUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function sendPaymentReceiptWhatsApp(data: ReceiptPayload): Promise<{ message: string; needsTapToShare?: boolean }> {
  const adminPhone10 = to10Digits(data.admin_phone);
  const memberPhone10 = to10Digits(data.member_phone);
  const summary = buildReceiptSummaryText(data);

  if (adminPhone10) {
    const opened = window.open(`https://wa.me/91${adminPhone10}?text=${encodeURIComponent(summary)}`, '_blank', 'noopener');
    if (opened) {
      return { message: `Opened Admin WhatsApp chat (+91 ${adminPhone10}).` };
    }
    return {
      message: `Tap "Open Admin WhatsApp (+91 ${adminPhone10})" below to send to Admin.`,
      needsTapToShare: true,
    };
  }
  if (memberPhone10) {
    window.open(`https://wa.me/91${memberPhone10}?text=${encodeURIComponent(summary)}`, '_blank', 'noopener');
    return { message: `Admin phone not set — opened Member WhatsApp (+91 ${memberPhone10}).` };
  }
  return { message: 'Set Admin phone number on Users page to open Admin WhatsApp.' };
}

