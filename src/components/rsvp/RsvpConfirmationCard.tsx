import { CheckCircle2, MapPin } from 'lucide-react';
import type { VoucherRegistration } from '../../services/rsvpApi';
import { VoucherDownloadButton } from './VoucherDownloadButton';

interface RsvpConfirmationCardProps {
  confirmation: VoucherRegistration;
  submittedPhone?: string;
  submittedCategoryLabel?: string;
  brandTitle: string;
  eventDateDisplay?: string;
  eventTimeDisplay?: string;
  venueName?: string | null;
  venueAddress?: string | null;
  onSubmitAnother?: () => void;
  onBackToInvitation: () => void;
}

function buildDirectionsUrl(address: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

export function RsvpConfirmationCard({
  confirmation,
  submittedPhone,
  submittedCategoryLabel,
  brandTitle,
  eventDateDisplay,
  eventTimeDisplay,
  venueName,
  venueAddress,
  onSubmitAnother,
  onBackToInvitation,
}: RsvpConfirmationCardProps) {
  const guests = Array.isArray(confirmation.guests) ? confirmation.guests : [];
  const primaryGuest = guests.find((g) => g.isPrimary) ?? guests[0] ?? null;
  const companionGuest = guests.find((g) => !g.isPrimary) ?? null;

  const primaryDisplayName = primaryGuest?.fullName?.trim() || 'Guest';
  const companionDisplayName = companionGuest?.fullName?.trim() || null;
  const relationshipLabel =
    confirmation.category_label || submittedCategoryLabel || null;

  return (
    <section
      aria-label="RSVP Confirmation"
      className="rounded-3xl border border-[#7B5849]/25 bg-white/95 p-6 shadow-[0_20px_50px_rgba(31,27,26,0.06)] sm:p-9"
    >
      {/* Confirmation Header */}
      <div className="flex flex-col items-start justify-between gap-4 border-b border-[#7B5849]/15 pb-6 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#6F3F47]/10 text-[#6F3F47]">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[11px] font-medium tracking-[0.3em] uppercase text-[#7B5849]">
              {brandTitle} · RSVP Confirmed
            </p>
            <h2 className="mt-1 font-serif text-2xl font-medium tracking-tight text-[#1F1B1A] sm:text-3xl">
              Thank You for Confirming
            </h2>
            <p className="mt-1 text-sm text-[#5C4E4A]">
              Your attendance has been recorded for the celebration.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] px-4 py-2.5 text-left sm:text-right">
          <p className="text-[10px] font-medium tracking-[0.22em] uppercase text-[#7B5849]">
            Reference
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tracking-[0.1em] text-[#6F3F47] tabular-nums">
            {confirmation.rsvp_reference}
          </p>
        </div>
      </div>

      {/* Attendance Summary */}
      <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8]/80 p-4">
          <dt className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#7B5849]">
            Guest Name
          </dt>
          <dd className="mt-1 font-serif text-xl font-medium text-[#1F1B1A]">
            {primaryDisplayName}
          </dd>
        </div>

        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8]/80 p-4">
          <dt className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#7B5849]">
            Contact Information
          </dt>
          <dd className="mt-1 break-all text-sm font-medium text-[#1F1B1A]">
            {confirmation.primary_email}
          </dd>
          {submittedPhone && submittedPhone.trim() && (
            <dd className="mt-0.5 text-xs text-[#5C4E4A]">
              {submittedPhone.trim()}
            </dd>
          )}
        </div>

        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8]/80 p-4">
          <dt className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#7B5849]">
            Relationship to Celebrant
          </dt>
          <dd className="mt-1 text-sm font-medium text-[#1F1B1A]">
            {relationshipLabel ?? 'Celebration Guest'}
          </dd>
        </div>

        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8]/80 p-4">
          <dt className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#7B5849]">
            Attendance
          </dt>
          <dd className="mt-1 text-sm font-medium text-[#1F1B1A] tabular-nums">
            {confirmation.party_size === 1
              ? '1 Person (Attending alone)'
              : '2 People (With companion)'}
          </dd>
          {confirmation.party_size === 2 && companionDisplayName && (
            <dd className="mt-1 text-xs text-[#5C4E4A]">
              Companion:{' '}
              <span className="font-medium text-[#1F1B1A]">
                {companionDisplayName}
              </span>
            </dd>
          )}
        </div>
      </dl>

      {/* Event Location & Get Directions */}
      <div className="mt-5 flex flex-col justify-between gap-4 rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] p-5 sm:flex-row sm:items-center">
        <div className="space-y-1 text-sm">
          <p className="text-[11px] font-medium tracking-[0.2em] uppercase text-[#7B5849]">
            Celebration Location &amp; Time
          </p>
          {(eventDateDisplay || eventTimeDisplay) && (
            <p className="font-medium text-[#1F1B1A]">
              {[eventDateDisplay, eventTimeDisplay].filter(Boolean).join(' · ')}
            </p>
          )}
          {venueName && venueName.trim() && (
            <p className="font-medium text-[#1F1B1A]">{venueName}</p>
          )}
          {venueAddress && (
            <p className="leading-relaxed text-[#5C4E4A]">{venueAddress}</p>
          )}
        </div>

        {venueAddress && (
          <a
            href={buildDirectionsUrl(venueAddress)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#6F3F47] bg-white px-6 py-2.5 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] transition-colors hover:bg-[#6F3F47] hover:text-white whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6F3F47]"
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>Get Directions</span>
          </a>
        )}
      </div>

      {/* Downloadable guest voucher */}
      <div className="mt-6 flex flex-col gap-2 rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.18em] uppercase text-[#7B5849]">Your attendance voucher</p>
          <p className="mt-1 font-mono text-sm font-semibold text-[#6F3F47]">{confirmation.voucher_code}</p>
          <p className="mt-1 text-xs text-[#5C4E4A]">{guests.some((guest) => guest.seatLabel || guest.seatNumber !== null) ? 'Your seating details are included.' : 'Seat allocation pending. Your voucher is valid without a seat number.'}</p>
        </div>
        <VoucherDownloadButton registration={confirmation} eventDate={[eventDateDisplay, eventTimeDisplay].filter(Boolean).join(' · ')} venueName={venueName} venueAddress={venueAddress} />
      </div>

      {/* Actions */}
      <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onBackToInvitation}
          className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-[#6F3F47] px-7 py-3 text-xs font-medium tracking-[0.18em] uppercase text-white transition-colors hover:bg-[#5B3239] cursor-pointer whitespace-nowrap"
        >
          Back to Invitation
        </button>

        {onSubmitAnother && (
          <button
            type="button"
            onClick={onSubmitAnother}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-[#7B5849]/35 bg-white px-6 py-3 text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer whitespace-nowrap"
          >
            Submit Another RSVP
          </button>
        )}
      </div>
    </section>
  );
}
