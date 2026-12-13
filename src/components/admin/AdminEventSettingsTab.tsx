import { useState, type FormEvent } from 'react';
import {
  ApiRequestError,
  createAdminEventApi,
  updateAdminEventConfigApi,
  type AdminEventOverview,
  type AdminPrincipal,
  type EventStatus,
} from '../../services/rsvpApi';

interface AdminEventSettingsTabProps {
  token: string;
  admin: AdminPrincipal;
  overview: AdminEventOverview;
  onRefresh: () => Promise<void>;
  onSelectEventId: (eventId: string) => void;
  onAuthExpired: () => void;
}

export function AdminEventSettingsTab({
  token,
  admin,
  overview,
  onRefresh,
  onSelectEventId,
  onAuthExpired,
}: AdminEventSettingsTabProps) {
  const [name, setName] = useState(overview.event.name);
  const [status, setStatus] = useState<EventStatus>(overview.event.status);
  const [totalCapacity, setTotalCapacity] = useState(
    overview.event.total_capacity
  );
  const [maxPartySize, setMaxPartySize] = useState(
    overview.event.max_party_size
  );
  const [rsvpOpen, setRsvpOpen] = useState(
    overview.settings?.rsvp_open ?? true
  );
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Super-admin create event state
  const [newSlug, setNewSlug] = useState('');
  const [newName, setNewName] = useState('');
  const [newCap, setNewCap] = useState(100);
  const [newMaxParty, setNewMaxParty] = useState(2);
  const [creating, setCreating] = useState(false);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNote(null);
    try {
      await updateAdminEventConfigApi(token, overview.event.id, {
        name: name.trim(),
        status,
        totalCapacity: Number(totalCapacity),
        maxPartySize: Math.min(2, Math.max(1, Number(maxPartySize))),
        rsvpOpen,
        requireInvitationEligibility: false,
      });
      await onRefresh();
      setSavedNote('Event configuration saved.');
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to update event configuration.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setSavedNote(null);
    try {
      const res = await createAdminEventApi(token, {
        slug: newSlug.trim().toLowerCase(),
        name: newName.trim(),
        totalCapacity: Number(newCap),
        maxPartySize: Number(newMaxParty),
        status: 'draft',
      });
      setNewSlug('');
      setNewName('');
      await onRefresh();
      onSelectEventId(res.event.id);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to create new event.'
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live RSVP Intake & Capacity Summary */}
      <div className="grid grid-cols-1 gap-4 rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:grid-cols-3 sm:p-6">
        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-4">
          <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
            Public RSVP Status
          </p>
          <p className="mt-1 font-serif text-2xl font-medium text-[#6F3F47]">
            {rsvpOpen ? 'Open for Guests' : 'Closed'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-4">
          <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
            Confirmed Attendees
          </p>
          <p className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
            {overview.metrics.totalRegisteredGuests} /{' '}
            {overview.metrics.totalCapacity}
          </p>
        </div>
        <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-4">
          <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
            Remaining Places
          </p>
          <p className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
            {overview.metrics.remainingCapacity}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSaveConfig}
        className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
      >
        <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
          Event &amp; RSVP Settings
        </h2>
        <p className="mt-1 text-xs text-[#5C4E4A]">
          Manage public RSVP intake, capacity limits, and publication status for{' '}
          <span className="font-mono text-[#6F3F47]">
            {overview.event.slug}
          </span>
          .
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="cfg-name"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Event Title
            </label>
            <input
              id="cfg-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="cfg-status"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Event Status
            </label>
            <select
              id="cfg-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as EventStatus)}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="cfg-capacity"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Total Guest Capacity
            </label>
            <input
              id="cfg-capacity"
              type="number"
              min={Math.max(
                1,
                overview.metrics.configuredActiveTableCapacity,
                overview.metrics.totalRegisteredGuests
              )}
              required
              value={totalCapacity}
              onChange={(e) => setTotalCapacity(Number(e.target.value))}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="cfg-party"
              className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
            >
              Max Attendees per RSVP (1 or 2)
            </label>
            <input
              id="cfg-party"
              type="number"
              min={1}
              max={2}
              required
              value={maxPartySize}
              onChange={(e) => setMaxPartySize(Number(e.target.value))}
              className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] p-4">
          <label className="flex min-h-[44px] items-center justify-between gap-4 text-sm text-[#1F1B1A] cursor-pointer">
            <div>
              <p className="font-medium text-[#1F1B1A]">
                Accept Public RSVP Submissions
              </p>
              <p className="text-xs text-[#5C4E4A]">
                When closed, guests visiting /rsvp will see that RSVP intake is
                closed.
              </p>
            </div>
            <input
              type="checkbox"
              checked={rsvpOpen}
              onChange={(e) => setRsvpOpen(e.target.checked)}
              className="h-5 w-5 accent-[#6F3F47] shrink-0"
            />
          </label>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-[#6F3F47]">
            {error}
          </p>
        )}
        {savedNote && (
          <p role="status" className="mt-4 text-sm text-[#6F3F47]">
            {savedNote}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="mt-5 min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2.5 text-xs font-medium tracking-[0.16em] uppercase text-white hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
        >
          {saving ? 'Saving Settings…' : 'Save Configuration'}
        </button>
      </form>

      {admin.isSuperAdmin && (
        <form
          onSubmit={handleCreateEvent}
          className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
        >
          <h3 className="font-serif text-xl font-medium text-[#1F1B1A]">
            Create New Draft Event (Super Admin)
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="new-ev-slug"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Event Slug *
              </label>
              <input
                id="new-ev-slug"
                type="text"
                required
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="event-slug"
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-ev-name"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Event Name *
              </label>
              <input
                id="new-ev-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Celebration Title"
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-ev-cap"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Total Capacity *
              </label>
              <input
                id="new-ev-cap"
                type="number"
                min={1}
                required
                value={newCap}
                onChange={(e) => setNewCap(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-ev-party"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Max Party Size
              </label>
              <input
                id="new-ev-party"
                type="number"
                min={1}
                max={10}
                required
                value={newMaxParty}
                onChange={(e) => setNewMaxParty(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="mt-4 min-h-[44px] rounded-full border border-[#6F3F47] px-6 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] hover:bg-[#6F3F47] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            {creating ? 'Creating Draft…' : 'Create Draft Event'}
          </button>
        </form>
      )}
    </div>
  );
}
