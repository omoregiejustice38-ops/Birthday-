import { Download } from 'lucide-react';
import type { VoucherRegistration } from '../../services/rsvpApi';

interface VoucherDownloadButtonProps {
  registration: VoucherRegistration;
  eventDate?: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
  compact?: boolean;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] as string);
}

export function VoucherDownloadButton({
  registration,
  eventDate,
  venueName,
  venueAddress,
  compact = false,
}: VoucherDownloadButtonProps) {
  const handleDownload = () => {
    const guests = Array.isArray(registration.guests) ? registration.guests : [];
    const primary = guests.find((guest) => guest.isPrimary) ?? guests[0];
    const companion = guests.find((guest) => !guest.isPrimary);
    const seats = guests
      .filter((guest) => guest.seatLabel || guest.seatNumber !== null)
      .map((guest) => [guest.zoneName, guest.tableLabel || guest.tableCode, guest.seatLabel || guest.seatNumber].filter(Boolean).map(escapeHtml).join(' · '));
    const seating = seats.length ? seats.join('<br>') : 'Seat allocation pending';
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      window.alert('Your browser blocked the voucher window. Allow pop-ups for this site and try again.');
      return;
    }

    const guestName = primary?.fullName?.trim() || 'Guest';
    const companionName = companion?.fullName?.trim();
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Forever Queen Voucher ${escapeHtml(registration.voucher_code)}</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:28px;background:#f7f2ef;color:#211b1a;font-family:Arial,sans-serif}
.sheet{max-width:720px;margin:24px auto;background:#fff;border:1px solid #d9c6bd;border-radius:22px;overflow:hidden}
.top{padding:34px 30px 24px;text-align:center;background:#fbf7f5;border-bottom:1px solid #e8dcd6}
.eyebrow{font-size:11px;letter-spacing:4px;text-transform:uppercase;color:#805d51}
h1{font-family:Georgia,serif;font-size:38px;font-weight:400;margin:12px 0 4px;color:#70434a}
.sub{font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#755b54}
.body{padding:28px 30px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.label{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#8a6b60;margin-bottom:6px}
.value{font-size:16px;font-weight:600;overflow-wrap:anywhere}
.code{margin:22px 0;padding:18px;border:1px dashed #bda49a;border-radius:14px;text-align:center}
.code strong{display:block;font-family:monospace;font-size:23px;letter-spacing:2px;color:#70434a}
.note{margin-top:22px;padding-top:18px;border-top:1px solid #eadfda;font-size:12px;line-height:1.7;color:#685953}
@media(max-width:520px){body{padding:8px}.sheet{margin:8px auto}.grid{grid-template-columns:1fr}h1{font-size:30px}.body{padding:22px}}
@media print{body{padding:0;background:#fff}.sheet{margin:0 auto;border:1px solid #cdbab1;box-shadow:none;break-inside:avoid}}
</style></head><body><main class="sheet">
<header class="top"><div class="eyebrow">Forever Queen</div><h1>70th Birthday Celebration</h1><div class="sub">Official Guest Attendance Voucher</div></header>
<section class="body"><div class="grid">
<div><div class="label">Guest Name</div><div class="value">${escapeHtml(guestName)}</div></div>
<div><div class="label">Attendance</div><div class="value">${Number(registration.party_size) === 2 ? '2 People' : '1 Person'}</div></div>
<div><div class="label">Companion</div><div class="value">${escapeHtml(companionName || (Number(registration.party_size) === 2 ? 'Name not provided' : 'None'))}</div></div>
<div><div class="label">Event Date</div><div class="value">${escapeHtml(eventDate || 'As stated on invitation')}</div></div>
<div><div class="label">Venue</div><div class="value">${escapeHtml(venueName || 'Celebration Venue')}</div></div>
<div><div class="label">Seating</div><div class="value">${seating}</div></div>
</div>
<div class="code"><div class="label">Voucher Code</div><strong>${escapeHtml(registration.voucher_code)}</strong><div style="margin-top:10px;font:12px monospace">RSVP: ${escapeHtml(registration.rsvp_reference)}</div></div>
<div class="note">${escapeHtml(venueAddress || '')}<br>This voucher confirms the registered attendance count. Present it at the entrance for check-in. If seating has not yet been assigned, seat details will be provided by the host.</div>
</section></main><script>window.addEventListener('load',function(){setTimeout(function(){window.focus();window.print()},350)});window.addEventListener('afterprint',function(){window.close()});</script></body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      className={compact
        ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#6F3F47] bg-[#6F3F47] px-3.5 py-1.5 text-xs font-medium tracking-[0.1em] uppercase text-white hover:bg-[#5B3239] cursor-pointer whitespace-nowrap'
        : 'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#6F3F47] px-6 py-3 text-xs font-medium tracking-[0.16em] uppercase text-white hover:bg-[#5B3239] cursor-pointer sm:w-auto'}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      <span>{compact ? 'Voucher' : 'Download Voucher'}</span>
    </button>
  );
}
