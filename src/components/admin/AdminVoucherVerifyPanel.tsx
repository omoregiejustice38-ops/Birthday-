import { useState, type FormEvent } from 'react';
import { CheckCircle2, RotateCcw, Search, Ticket } from 'lucide-react';
import {
  ApiRequestError,
  checkinAttendeeApi,
  undoCheckinAttendeeApi,
  verifyVoucherAdminApi,
  type VoucherRegistration,
} from '../../services/rsvpApi';

interface AdminVoucherVerifyPanelProps {
  token: string;
  eventId: string;
  onMutated: () => Promise<void>;
  onAuthExpired: () => void;
}

export function AdminVoucherVerifyPanel({
  token,
  eventId,
  onMutated,
  onAuthExpired,
}: AdminVoucherVerifyPanelProps) {
  const [queryType, setQueryType] = useState<'code' | 'token'>('code');
  const [queryValue, setQueryValue] = useState('');
  const [searching, setSearching] = useState(false);
  const [busyAttendeeId, setBusyAttendeeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<VoucherRegistration | null>(null);

  const runSearch = async (valueToSearch: string) => {
    const clean = valueToSearch.trim();
    if (!clean) {
      setError('Enter a voucher code or verification token.');
      return;
    }

    setSearching(true);
    setError(null);
    try {
      const res = await verifyVoucherAdminApi(
        token,
        eventId,
        queryType === 'code'
          ? { voucherCode: clean.toUpperCase() }
          : { verificationToken: clean }
      );
      setVoucher(res.voucher);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setVoucher(null);
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to verify voucher.'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runSearch(queryValue);
  };

  const handleToggleCheckin = async (
    attendeeId: string,
    currentlyCheckedIn: boolean
  ) => {
    setBusyAttendeeId(attendeeId);
    setError(null);
    try {
      if (currentlyCheckedIn) {
        await undoCheckinAttendeeApi(token, eventId, attendeeId);
      } else {
        await checkinAttendeeApi(token, eventId, attendeeId);
      }
      await onMutated();
      if (voucher) {
        await runSearch(
          queryType === 'code' ? voucher.voucher_code : voucher.verification_token
        );
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to update check-in status.'
      );
    } finally {
      setBusyAttendeeId(null);
    }
  };

  return (
    <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3 border-b border-[#7B5849]/15 pb-4">
        <Ticket className="mt-0.5 h-5 w-5 shrink-0 text-[#6F3F47]" aria-hidden="true" />
        <div>
          <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
            Door Check-In &amp; Voucher Verification
          </h2>
          <p className="mt-1 text-xs text-[#5C4E4A]">
            Verify guest vouchers by code (e.g. FQ-12AB34CD) or full
            verification token and mark attendees checked in.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <div className="sm:w-44">
          <label
            htmlFor="verify-lookup-type"
            className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
          >
            Lookup By
          </label>
          <select
            id="verify-lookup-type"
            value={queryType}
            onChange={(e) => setQueryType(e.target.value as 'code' | 'token')}
            className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
          >
            <option value="code">Voucher Code</option>
            <option value="token">Verification Token</option>
          </select>
        </div>

        <div className="flex-1">
          <label
            htmlFor="verify-query-input"
            className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
          >
            {queryType === 'code' ? 'Voucher Code' : 'Verification Token'}
          </label>
          <input
            id="verify-query-input"
            type="text"
            value={queryValue}
            onChange={(e) => setQueryValue(e.target.value)}
            placeholder={
              queryType === 'code' ? 'FQ-XXXXXXXX' : '32-char verification token'
            }
            className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm text-[#1F1B1A] placeholder:font-sans placeholder:text-[#7B5849]/55 focus:border-[#6F3F47] focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={searching}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#6F3F47] px-6 py-2.5 text-xs font-medium tracking-[0.16em] uppercase text-white transition-colors hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span>{searching ? 'Verifying…' : 'Verify Voucher'}</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-4 text-sm text-[#6F3F47]">
          {error}
        </p>
      )}

      {voucher && (
        <div className="mt-5 rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-2 border-b border-[#7B5849]/15 pb-3 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono text-base font-semibold tracking-[0.1em] text-[#6F3F47] tabular-nums">
                {voucher.voucher_code} · {voucher.rsvp_reference}
              </p>
              <p className="mt-0.5 text-xs text-[#5C4E4A]">
                {voucher.primary_email} · Party of {voucher.party_size}
                {voucher.category_label ? ` · ${voucher.category_label}` : ''}
              </p>
            </div>
            <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#1F1B1A]">
              Voucher: {voucher.voucher_status.replaceAll('_', ' ')} · RSVP:{' '}
              {voucher.rsvp_status}
            </p>
          </div>

          <div className="mt-3 divide-y divide-[#7B5849]/15">
            {voucher.guests.map((guest) => (
              <div
                key={guest.attendeeId}
                className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="text-sm font-semibold text-[#1F1B1A]">
                    {guest.fullName?.trim() ||
                      (guest.isPrimary
                        ? 'Primary Guest'
                        : 'Accompanying Guest (Name not provided)')}
                  </p>
                  <p className="text-xs text-[#5C4E4A] tabular-nums">
                    {guest.isPrimary ? 'Primary Guest' : 'Companion'} ·{' '}
                    {guest.seatLabel
                      ? `${guest.zoneName ?? ''} ${guest.tableLabel ?? ''} · Seat ${guest.seatLabel}`
                      : 'No seat assigned'}
                  </p>
                </div>

                {voucher.rsvp_status === 'confirmed' && (
                  <button
                    type="button"
                    disabled={busyAttendeeId === guest.attendeeId}
                    onClick={() =>
                      void handleToggleCheckin(
                        guest.attendeeId,
                        guest.checkedIn
                      )
                    }
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-xs font-medium tracking-[0.14em] uppercase transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                      guest.checkedIn
                        ? 'border-[#7B5849]/40 bg-white text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47]'
                        : 'border-[#6F3F47] bg-[#6F3F47] text-white hover:bg-[#5B3239]'
                    }`}
                  >
                    {guest.checkedIn ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Undo Check-In</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Check In Guest</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
