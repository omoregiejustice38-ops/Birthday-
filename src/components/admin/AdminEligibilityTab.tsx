import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search } from 'lucide-react';
import {
  ApiRequestError,
  upsertEligibilityRecordApi,
  type AdminEligibilityRecord,
  type AdminEventOverview,
} from '../../services/rsvpApi';

interface AdminEligibilityTabProps {
  token: string;
  overview: AdminEventOverview;
  onRefresh: () => Promise<void>;
  onAuthExpired: () => void;
}

export function AdminEligibilityTab({
  token,
  overview,
  onRefresh,
  onAuthExpired,
}: AdminEligibilityTabProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [maxAllowedGuests, setMaxAllowedGuests] = useState(
    overview.event.max_party_size
  );
  const [isEligible, setIsEligible] = useState(true);
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const categoryById = useMemo(
    () => new Map(overview.categories.map((c) => [c.id, c])),
    [overview.categories]
  );

  const rsvpByEligibilityId = useMemo(() => {
    const map = new Map<string, (typeof overview.rsvps)[number]>();
    for (const r of overview.rsvps) {
      if (r.eligibility_id && r.status === 'confirmed') {
        map.set(r.eligibility_id, r);
      }
    }
    return map;
  }, [overview.rsvps]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return overview.eligibilityRecords;
    return overview.eligibilityRecords.filter((rec) =>
      [rec.guest_name, rec.invitation_code, rec.email ?? '', rec.notes]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [overview.eligibilityRecords, search]);

  const resetForm = () => {
    setEditingId(null);
    setGuestName('');
    setInvitationCode('');
    setEmail('');
    setPhone('');
    setCategoryId('');
    setMaxAllowedGuests(overview.event.max_party_size);
    setIsEligible(true);
    setNotes('');
    setError(null);
  };

  const startEdit = (rec: AdminEligibilityRecord) => {
    setEditingId(rec.id);
    setGuestName(rec.guest_name);
    setInvitationCode(rec.invitation_code);
    setEmail(rec.email ?? '');
    setPhone(rec.phone ?? '');
    setCategoryId(rec.category_id ?? '');
    setMaxAllowedGuests(rec.max_allowed_guests);
    setIsEligible(rec.is_eligible);
    setNotes(rec.notes);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!guestName.trim()) {
      setError('Guest full name is required.');
      return;
    }

    setSaving(true);
    try {
      await upsertEligibilityRecordApi(token, overview.event.id, {
        eligibilityId: editingId,
        invitationCode: invitationCode.trim().toUpperCase() || null,
        guestName: guestName.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        categoryId: categoryId || null,
        maxAllowedGuests: Number(maxAllowedGuests),
        isEligible,
        notes: notes.trim(),
      });
      resetForm();
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to save invitation eligibility record.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (rec: AdminEligibilityRecord) => {
    setTogglingId(rec.id);
    setError(null);
    try {
      await upsertEligibilityRecordApi(token, overview.event.id, {
        eligibilityId: rec.id,
        isEligible: !rec.is_eligible,
      });
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to update eligibility status.'
      );
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#7B5849]/15 pb-4">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#6F3F47]" aria-hidden="true" />
            <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
              {editingId
                ? 'Edit Invitation Eligibility'
                : 'Add Eligible Guest Invitation'}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium tracking-[0.14em] uppercase text-[#6F3F47] underline underline-offset-4 cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="elig-guest-name"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Invited Guest Name *
            </label>
            <input
              id="elig-guest-name"
              type="text"
              required
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Full name"
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="elig-code"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Invitation Code (Optional)
            </label>
            <input
              id="elig-code"
              type="text"
              value={invitationCode}
              onChange={(e) => setInvitationCode(e.target.value.toUpperCase())}
              placeholder="Auto-generated if blank"
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm uppercase text-[#1F1B1A] placeholder:font-sans placeholder:normal-case focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="elig-email"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Invited Email (Optional)
            </label>
            <input
              id="elig-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="guest@example.com"
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="elig-category"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Relationship Category
            </label>
            <select
              id="elig-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              <option value="">None / General</option>
              {overview.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label} ({cat.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="elig-max-guests"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Max Party Allowance
            </label>
            <select
              id="elig-max-guests"
              value={maxAllowedGuests}
              onChange={(e) => setMaxAllowedGuests(Number(e.target.value))}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              {Array.from(
                { length: Math.max(1, overview.event.max_party_size) },
                (_, idx) => idx + 1
              ).map((num) => (
                <option key={num} value={num}>
                  {num} {num === 1 ? 'Guest' : 'Guests'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="elig-phone"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Phone (Optional)
            </label>
            <input
              id="elig-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1…"
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="elig-notes"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Host Notes
            </label>
            <input
              id="elig-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional internal note"
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div className="flex items-end justify-between gap-4">
            <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-[#1F1B1A] cursor-pointer">
              <input
                type="checkbox"
                checked={isEligible}
                onChange={(e) => setIsEligible(e.target.checked)}
                className="h-4 w-4 accent-[#6F3F47]"
              />
              <span>Invitation Eligible / Active</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2.5 text-xs font-medium tracking-[0.16em] uppercase text-white transition-colors hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {saving
                ? 'Saving…'
                : editingId
                  ? 'Save Changes'
                  : 'Create Invitation'}
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm text-[#6F3F47]">
            {error}
          </p>
        )}
      </form>

      {/* Invitation Directory */}
      <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#7B5849]/15 pb-4 sm:flex-row sm:items-center">
          <h3 className="font-serif text-xl font-medium text-[#1F1B1A]">
            Invitation Roster ({overview.eligibilityRecords.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7B5849]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter invitations…"
              aria-label="Filter invitation eligibility list"
              className="w-full min-h-[40px] rounded-full border border-[#7B5849]/25 bg-[#FCF9F8] pr-4 pl-10 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>
        </div>

        {filteredRecords.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#5C4E4A]">
            {overview.eligibilityRecords.length === 0
              ? 'No invitation eligibility records added yet. Add your first invited guest above.'
              : 'No invitation records matched your search.'}
          </p>
        ) : (
          <div className="divide-y divide-[#7B5849]/15">
            {filteredRecords.map((rec) => {
              const cat = rec.category_id
                ? categoryById.get(rec.category_id)
                : null;
              const confirmedRsvp = rsvpByEligibilityId.get(rec.id);

              return (
                <div
                  key={rec.id}
                  className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono text-sm font-semibold tracking-[0.08em] text-[#6F3F47]">
                        {rec.invitation_code}
                      </span>
                      <span className="font-medium text-[#1F1B1A]">
                        {rec.guest_name}
                      </span>
                      <span className="text-xs tracking-[0.12em] uppercase text-[#5C4E4A]">
                        {rec.is_eligible ? 'Eligible' : 'Revoked'}
                        {cat ? ` · ${cat.label}` : ''}
                        {` · Max ${rec.max_allowed_guests}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5C4E4A]">
                      {rec.email ?? 'No email preset'}
                      {rec.phone ? ` · ${rec.phone}` : ''}
                      {confirmedRsvp
                        ? ` · Registered (${confirmedRsvp.rsvp_reference})`
                        : ''}
                      {rec.notes ? ` · ${rec.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(rec)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#1F1B1A] hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={togglingId === rec.id}
                      onClick={() => void handleQuickToggle(rec)}
                      className="min-h-[40px] rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {rec.is_eligible ? 'Revoke' : 'Restore'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
