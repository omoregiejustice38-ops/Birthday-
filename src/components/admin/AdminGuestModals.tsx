import { useState, type FormEvent } from 'react';
import { CheckCircle2, Pencil, RotateCcw, X } from 'lucide-react';
import {
  ApiRequestError,
  updateAdminRsvpApi,
  type AdminAttendeeRow,
  type AdminRelationshipCategory,
  type AdminRsvpRow,
  type AdminSeatRow,
  type AdminSeatingTable,
  type AdminSeatingZone,
} from '../../services/rsvpApi';

interface AdminGuestDetailModalProps {
  rsvp: AdminRsvpRow;
  attendees: AdminAttendeeRow[];
  category: AdminRelationshipCategory | null;
  seatsByAttendeeId: Map<string, AdminSeatRow>;
  tableById: Map<string, AdminSeatingTable>;
  zoneById: Map<string, AdminSeatingZone>;
  busyAttendeeId: string | null;
  onClose: () => void;
  onEdit: () => void;
  onToggleCheckin: (attendeeId: string, currentlyCheckedIn: boolean) => Promise<void>;
}

export function AdminGuestDetailModal({
  rsvp,
  attendees,
  category,
  seatsByAttendeeId,
  tableById,
  zoneById,
  busyAttendeeId,
  onClose,
  onEdit,
  onToggleCheckin,
}: AdminGuestDetailModalProps) {
  const primary = attendees.find((a) => a.is_primary) ?? attendees[0] ?? null;
  const companion = attendees.find((a) => !a.is_primary) ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-detail-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B1A]/50 p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-[#7B5849]/30 bg-[#FCF9F8] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#7B5849]/20 bg-white px-5 py-4 sm:px-6">
          <div>
            <p className="font-mono text-xs tracking-[0.16em] uppercase text-[#7B5849]">
              {rsvp.rsvp_reference} ·{' '}
              {rsvp.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
            </p>
            <h3
              id="guest-detail-dialog-title"
              className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A]"
            >
              {primary?.full_name?.trim() || 'Guest Registration'}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close registration details"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#5C4E4A] hover:bg-[#FCF9F8] hover:text-[#1F1B1A] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#7B5849]/20 bg-white p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Contact Email
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A] break-all">
                {rsvp.primary_email}
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Phone Number
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A]">
                {rsvp.primary_phone?.trim() || 'Not provided'}
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Relationship to Celebrant
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A]">
                {category?.label ?? 'Unspecified'}
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Attendance Count
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A] tabular-nums">
                {rsvp.party_size} {rsvp.party_size === 1 ? 'Guest (Solo)' : 'Guests (With Companion)'}
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Companion Name
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A]">
                {rsvp.party_size === 2
                  ? companion?.full_name?.trim() || 'Not provided (Optional)'
                  : 'N/A (Attending Alone)'}
              </p>
            </div>
            <div>
              <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                Submitted On
              </p>
              <p className="mt-0.5 text-sm font-medium text-[#1F1B1A] tabular-nums">
                {new Date(rsvp.created_at).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
            <h4 className="text-xs font-semibold tracking-[0.16em] uppercase text-[#7B5849]">
              Individual Attendees &amp; Check-In
            </h4>
            <div className="mt-3 divide-y divide-[#7B5849]/15">
              {attendees.map((att) => {
                const seat = seatsByAttendeeId.get(att.id);
                const table = seat ? tableById.get(seat.table_id) : undefined;
                const zone = table ? zoneById.get(table.zone_id) : undefined;

                return (
                  <div
                    key={att.id}
                    className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#1F1B1A]">
                        {att.full_name?.trim() ||
                          (att.is_primary
                            ? 'Primary Guest'
                            : 'Companion (Name not provided)')}
                        <span className="ml-2 text-xs font-normal tracking-[0.1em] uppercase text-[#7B5849]">
                          · {att.is_primary ? 'Primary' : 'Companion'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#5C4E4A] tabular-nums">
                        {att.checked_in && att.checked_in_at
                          ? `Checked in ${new Date(
                              att.checked_in_at
                            ).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : 'Awaiting arrival'}
                        {seat
                          ? ` · ${zone ? `${zone.name} · ` : ''}${
                              table?.label ?? ''
                            } Seat ${seat.seat_label}`
                          : ''}
                      </p>
                    </div>

                    {rsvp.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={busyAttendeeId === att.id}
                        onClick={() =>
                          void onToggleCheckin(att.id, att.checked_in)
                        }
                        className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium tracking-[0.12em] uppercase transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                          att.checked_in
                            ? 'border-[#7B5849]/35 bg-[#FCF9F8] text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47]'
                            : 'border-[#6F3F47] bg-[#6F3F47] text-white hover:bg-[#5B3239]'
                        }`}
                      >
                        {att.checked_in ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Undo Check-In</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Check In</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#7B5849]/20 bg-white px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#6F3F47] px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#6F3F47] hover:bg-[#6F3F47] hover:text-white cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit Guest Info</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-full bg-[#1F1B1A] px-6 py-2 text-xs font-medium tracking-[0.14em] uppercase text-white hover:bg-[#3A3230] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface AdminEditRsvpModalProps {
  token: string;
  eventId: string;
  rsvp: AdminRsvpRow;
  attendees: AdminAttendeeRow[];
  categories: AdminRelationshipCategory[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  onAuthExpired: () => void;
}

export function AdminEditRsvpModal({
  token,
  eventId,
  rsvp,
  attendees,
  categories,
  onClose,
  onSaved,
  onAuthExpired,
}: AdminEditRsvpModalProps) {
  const primary = attendees.find((a) => a.is_primary) ?? attendees[0] ?? null;
  const companion = attendees.find((a) => !a.is_primary) ?? null;
  const initialCategoryCode =
    categories.find((c) => c.id === rsvp.category_id)?.code ??
    categories[0]?.code ??
    'family';

  const [primaryName, setPrimaryName] = useState(primary?.full_name ?? '');
  const [email, setEmail] = useState(rsvp.primary_email);
  const [phone, setPhone] = useState(rsvp.primary_phone ?? '');
  const [categoryCode, setCategoryCode] = useState(initialCategoryCode);
  const [partySize, setPartySize] = useState<number>(
    Math.min(2, Math.max(1, Number(rsvp.party_size || 1)))
  );
  const [companionName, setCompanionName] = useState(companion?.full_name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.is_active);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!primaryName.trim()) {
      setError('Primary guest full name is required.');
      return;
    }
    if (!email.trim()) {
      setError('A valid contact email is required.');
      return;
    }

    setSaving(true);
    try {
      await updateAdminRsvpApi(token, eventId, rsvp.id, {
        primaryName: primaryName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
        categoryCode: categoryCode || null,
        partySize,
        companionName:
          partySize === 2 && companionName.trim()
            ? companionName.trim()
            : null,
      });
      await onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to update guest registration.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-rsvp-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B1A]/50 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#7B5849]/30 bg-[#FCF9F8] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#7B5849]/20 bg-white px-5 py-4 sm:px-6">
          <div>
            <p className="font-mono text-xs tracking-[0.16em] uppercase text-[#7B5849]">
              {rsvp.rsvp_reference}
            </p>
            <h3
              id="edit-rsvp-dialog-title"
              className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A]"
            >
              Edit Guest Information
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit guest dialog"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#5C4E4A] hover:bg-[#FCF9F8] hover:text-[#1F1B1A] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <div>
            <label
              htmlFor="edit-primary-name"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Primary Guest Full Name *
            </label>
            <input
              id="edit-primary-name"
              type="text"
              required
              value={primaryName}
              onChange={(e) => setPrimaryName(e.target.value)}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-email"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Email Address *
              </label>
              <input
                id="edit-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="edit-phone"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Phone Number (Optional)
              </label>
              <input
                id="edit-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-relationship"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Relationship to Celebrant
              </label>
              <select
                id="edit-relationship"
                value={categoryCode}
                onChange={(e) => setCategoryCode(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                {activeCategories.map((cat) => (
                  <option key={cat.id} value={cat.code}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-party-size"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Number of Attendees
              </label>
              <select
                id="edit-party-size"
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                <option value={1}>1 — Attending Alone</option>
                <option value={2}>2 — With Companion</option>
              </select>
            </div>
          </div>

          {partySize === 2 && (
            <div>
              <label
                htmlFor="edit-companion-name"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Companion Name (Optional)
              </label>
              <input
                id="edit-companion-name"
                type="text"
                value={companionName}
                onChange={(e) => setCompanionName(e.target.value)}
                placeholder="Leave blank if companion name not provided"
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-white px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-2xl border border-[#6F3F47]/40 bg-white p-3.5 text-sm text-[#6F3F47]"
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#7B5849]/20 bg-white px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-full border border-[#7B5849]/35 px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#5C4E4A] hover:text-[#1F1B1A] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2 text-xs font-medium tracking-[0.14em] uppercase text-white hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving Changes…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
