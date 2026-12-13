import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Download,
  Eye,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  ApiRequestError,
  cancelRsvpApi,
  checkinAttendeeApi,
  deleteAdminRsvpApi,
  undoCheckinAttendeeApi,
  type AdminEventOverview,
  type AdminRsvpRow,
} from '../../services/rsvpApi';
import {
  buildGuestRegisterCsv,
  triggerCsvDownload,
} from '../../utils/csvExport';
import { AdminEditRsvpModal, AdminGuestDetailModal } from './AdminGuestModals';
import { AdminReassignModal } from './AdminReassignModal';
import { VoucherDownloadButton } from '../rsvp/VoucherDownloadButton';

interface AdminOverviewAndGuestsTabProps {
  token: string;
  overview: AdminEventOverview;
  initialInspectRsvpId?: string | null;
  onClearInitialInspect?: () => void;
  onRefresh: () => Promise<void>;
  onAuthExpired: () => void;
}

type GuestFilter =
  | 'all'
  | 'confirmed'
  | 'cancelled'
  | 'checked_in'
  | 'pending_checkin';

type PartyFilter = 'all' | 'solo' | 'companion';

export function AdminOverviewAndGuestsTab({
  token,
  overview,
  initialInspectRsvpId = null,
  onClearInitialInspect,
  onRefresh,
  onAuthExpired,
}: AdminOverviewAndGuestsTabProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GuestFilter>('all');
  const [relationshipFilter, setRelationshipFilter] = useState<string>('all');
  const [partyFilter, setPartyFilter] = useState<PartyFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelRsvpId, setConfirmCancelRsvpId] = useState<string | null>(
    null
  );
  const [confirmDeleteRsvpId, setConfirmDeleteRsvpId] = useState<string | null>(
    null
  );
  const [detailTargetId, setDetailTargetId] = useState<string | null>(
    initialInspectRsvpId
  );
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [reassignTarget, setReassignTarget] = useState<AdminRsvpRow | null>(
    null
  );
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (initialInspectRsvpId) {
      setDetailTargetId(initialInspectRsvpId);
    }
  }, [initialInspectRsvpId]);

  const zoneById = useMemo(
    () => new Map(overview.zones.map((z) => [z.id, z])),
    [overview.zones]
  );
  const tableById = useMemo(
    () => new Map(overview.tables.map((t) => [t.id, t])),
    [overview.tables]
  );
  const seatByAttendeeId = useMemo(() => {
    const map = new Map<string, (typeof overview.seats)[number]>();
    for (const s of overview.seats) {
      if (s.attendee_id) map.set(s.attendee_id, s);
    }
    return map;
  }, [overview.seats]);
  const categoryById = useMemo(
    () => new Map(overview.categories.map((c) => [c.id, c])),
    [overview.categories]
  );
  const attendeesByRsvpId = useMemo(() => {
    const map = new Map<string, typeof overview.attendees>();
    for (const a of overview.attendees) {
      const list = map.get(a.rsvp_id) ?? [];
      list.push(a);
      map.set(a.rsvp_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
    }
    return map;
  }, [overview.attendees]);

  const filteredRsvps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.rsvps.filter((rsvp) => {
      const attList = attendeesByRsvpId.get(rsvp.id) ?? [];
      const anyCheckedIn = attList.some((a) => a.checked_in);
      const allCheckedIn =
        attList.length > 0 && attList.every((a) => a.checked_in);

      if (filter === 'confirmed' && rsvp.status !== 'confirmed') return false;
      if (filter === 'cancelled' && rsvp.status !== 'cancelled') return false;
      if (
        filter === 'checked_in' &&
        (rsvp.status !== 'confirmed' || !anyCheckedIn)
      ) {
        return false;
      }
      if (
        filter === 'pending_checkin' &&
        (rsvp.status !== 'confirmed' || allCheckedIn)
      ) {
        return false;
      }

      if (
        relationshipFilter !== 'all' &&
        (rsvp.category_id ?? '') !== relationshipFilter
      ) {
        return false;
      }

      if (partyFilter === 'solo' && Number(rsvp.party_size) !== 1) return false;
      if (partyFilter === 'companion' && Number(rsvp.party_size) !== 2) {
        return false;
      }

      if (!q) return true;
      const seatLabels = attList
        .map((a) => seatByAttendeeId.get(a.id)?.seat_label ?? '')
        .join(' ');
      const categoryLabel = rsvp.category_id
        ? categoryById.get(rsvp.category_id)?.label ?? ''
        : '';
      const haystack = [
        rsvp.rsvp_reference,
        rsvp.primary_email,
        rsvp.primary_phone ?? '',
        ...attList.map((a) => a.full_name ?? ''),
        categoryLabel,
        seatLabels,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [
    overview.rsvps,
    attendeesByRsvpId,
    categoryById,
    seatByAttendeeId,
    search,
    filter,
    relationshipFilter,
    partyFilter,
  ]);

  const filteredGuestTotal = useMemo(
    () =>
      filteredRsvps
        .filter((r) => r.status === 'confirmed')
        .reduce((sum, r) => sum + Number(r.party_size ?? 0), 0),
    [filteredRsvps]
  );

  const detailTargetRsvp = useMemo(
    () =>
      detailTargetId
        ? overview.rsvps.find((r) => r.id === detailTargetId) ?? null
        : null,
    [detailTargetId, overview.rsvps]
  );

  const editTargetRsvp = useMemo(
    () =>
      editTargetId
        ? overview.rsvps.find((r) => r.id === editTargetId) ?? null
        : null,
    [editTargetId, overview.rsvps]
  );

  const handleToggleCheckin = async (
    attendeeId: string,
    currentlyCheckedIn: boolean
  ) => {
    setBusyId(attendeeId);
    setActionError(null);
    try {
      if (currentlyCheckedIn) {
        await undoCheckinAttendeeApi(token, overview.event.id, attendeeId);
      } else {
        await checkinAttendeeApi(token, overview.event.id, attendeeId);
      }
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to update check-in status.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelRsvp = async (rsvpId: string) => {
    setBusyId(rsvpId);
    setActionError(null);
    try {
      await cancelRsvpApi(token, overview.event.id, rsvpId);
      setConfirmCancelRsvpId(null);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to cancel RSVP.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRsvp = async (rsvpId: string) => {
    setBusyId(rsvpId);
    setActionError(null);
    try {
      await deleteAdminRsvpApi(token, overview.event.id, rsvpId);
      setConfirmDeleteRsvpId(null);
      if (detailTargetId === rsvpId) {
        setDetailTargetId(null);
        onClearInitialInspect?.();
      }
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setActionError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to remove RSVP record.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    const csv = buildGuestRegisterCsv({
      rsvps: filteredRsvps,
      attendeesByRsvpId,
      categoryById,
    });
    triggerCsvDownload(csv, overview.event.slug);
  };

  return (
    <div className="space-y-5">
      {/* Search, Multi-Facet Filter & CSV Export Toolbar */}
      <div className="space-y-3 rounded-3xl border border-[#7B5849]/20 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#7B5849]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by guest name, companion, email, phone, or relationship…"
              aria-label="Search guest registrations"
              className="w-full min-h-[44px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] pr-4 pl-10 text-sm text-[#1F1B1A] placeholder:text-[#7B5849]/60 focus:border-[#6F3F47] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              id="guest-status-filter"
              aria-label="Filter by RSVP status"
              value={filter}
              onChange={(e) => setFilter(e.target.value as GuestFilter)}
              className="min-h-[44px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              <option value="all">All Statuses ({overview.rsvps.length})</option>
              <option value="confirmed">
                Confirmed ({overview.metrics.confirmedRsvps})
              </option>
              <option value="pending_checkin">Awaiting Check-In</option>
              <option value="checked_in">Checked In</option>
              <option value="cancelled">
                Cancelled ({overview.metrics.cancelledRsvps})
              </option>
            </select>

            <select
              id="guest-relationship-filter"
              aria-label="Filter by relationship"
              value={relationshipFilter}
              onChange={(e) => setRelationshipFilter(e.target.value)}
              className="min-h-[44px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              <option value="all">All Relationships</option>
              {overview.categories
                .filter((cat) => cat.is_active)
                .map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
            </select>

            <select
              id="guest-party-filter"
              aria-label="Filter by attendance size"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value as PartyFilter)}
              className="min-h-[44px] rounded-2xl border border-[#7B5849]/25 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
            >
              <option value="all">All Attendance</option>
              <option value="solo">Attending Alone (1)</option>
              <option value="companion">With Companion (2)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 pt-1 sm:flex-row sm:items-center">
          <p className="text-xs text-[#5C4E4A] tabular-nums">
            Showing{' '}
            <strong className="font-semibold text-[#1F1B1A]">
              {filteredRsvps.length}
            </strong>{' '}
            RSVP {filteredRsvps.length === 1 ? 'submission' : 'submissions'} ·{' '}
            <strong className="font-semibold text-[#6F3F47]">
              {filteredGuestTotal}
            </strong>{' '}
            confirmed {filteredGuestTotal === 1 ? 'attendee' : 'attendees'}
          </p>

          <button
            type="button"
            disabled={filteredRsvps.length === 0}
            onClick={handleExportCsv}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full border border-[#6F3F47] bg-[#6F3F47] px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-white transition-colors hover:bg-[#5B3239] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV ({filteredRsvps.length})</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-[#6F3F47]/40 bg-white p-4 text-sm text-[#6F3F47]"
        >
          {actionError}
        </div>
      )}

      {filteredRsvps.length === 0 ? (
        <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-8 text-center">
          <p className="font-serif text-xl text-[#1F1B1A]">
            {overview.rsvps.length === 0
              ? 'No guest RSVPs recorded yet'
              : 'No RSVPs match the current filters'}
          </p>
          <p className="mt-1 text-sm text-[#5C4E4A]">
            {overview.rsvps.length === 0
              ? 'Once guests submit their RSVP, their names, contact details, relationships, and companion status will appear here.'
              : 'Clear your search query or select a different filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRsvps.map((rsvp) => {
            const attList = attendeesByRsvpId.get(rsvp.id) ?? [];
            const primaryAttendee =
              attList.find((a) => a.is_primary) ?? attList[0] ?? null;
            const companionAttendee =
              attList.find((a) => !a.is_primary) ?? null;
            const category = rsvp.category_id
              ? categoryById.get(rsvp.category_id)
              : null;
            const anyCheckedIn = attList.some((a) => a.checked_in);
            const isConfirmed = rsvp.status === 'confirmed';
            const hasSeatsConfigured = overview.seats.length > 0;
            const voucher = overview.vouchers.find((item) => item.rsvp_id === rsvp.id) ?? null;

            return (
              <article
                key={rsvp.id}
                className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
              >
                {/* Header Row */}
                <div className="flex flex-col justify-between gap-3 border-b border-[#7B5849]/15 pb-4 lg:flex-row lg:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="font-serif text-xl font-medium text-[#1F1B1A]">
                        {primaryAttendee?.full_name?.trim() || 'Guest'}
                      </h3>
                      <span className="text-xs font-medium tracking-[0.12em] uppercase text-[#6F3F47]">
                        ·{' '}
                        {rsvp.party_size === 1
                          ? 'Attending Alone (1)'
                          : 'With Companion (2)'}
                      </span>
                      {category && (
                        <span className="text-xs tracking-[0.12em] uppercase text-[#7B5849]">
                          · {category.label}
                        </span>
                      )}
                      {!isConfirmed && (
                        <span className="text-xs font-medium tracking-[0.12em] uppercase text-[#5C4E4A]">
                          · Cancelled
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-sm text-[#5C4E4A]">
                      {rsvp.primary_email}
                      {rsvp.primary_phone ? ` · ${rsvp.primary_phone}` : ''}
                    </p>

                    <p className="mt-1 font-mono text-xs text-[#7B5849] tabular-nums">
                      {rsvp.rsvp_reference}
                      {' · '}
                      Registered{' '}
                      {new Date(rsvp.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                      {rsvp.party_size === 2 &&
                        (companionAttendee?.full_name?.trim()
                          ? ` · Companion: ${companionAttendee.full_name.trim()}`
                          : ' · Companion: Name not provided')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isConfirmed && voucher && (
                      <VoucherDownloadButton
                        compact
                        registration={voucher}
                        eventDate={overview.event.starts_at ? new Date(overview.event.starts_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null}
                        venueName={overview.event.venue_name}
                        venueAddress={overview.event.venue_address}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailTargetId(rsvp.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#1F1B1A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Details</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditTargetId(rsvp.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#1F1B1A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    {isConfirmed && hasSeatsConfigured && (
                      <button
                        type="button"
                        onClick={() => setReassignTarget(rsvp)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#1F1B1A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer whitespace-nowrap"
                      >
                        <ArrowLeftRight
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>Reassign Seats</span>
                      </button>
                    )}

                    {isConfirmed &&
                      (confirmCancelRsvpId === rsvp.id ? (
                        <div className="flex items-center gap-2 rounded-full border border-[#6F3F47]/40 bg-[#FCF9F8] px-3 py-1">
                          <span className="text-xs text-[#6F3F47]">
                            Cancel RSVP?
                          </span>
                          <button
                            type="button"
                            disabled={busyId === rsvp.id}
                            onClick={() => void handleCancelRsvp(rsvp.id)}
                            className="min-h-[32px] rounded-full bg-[#6F3F47] px-3 text-xs font-medium uppercase text-white cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelRsvpId(null)}
                            className="min-h-[32px] rounded-full px-2.5 text-xs uppercase text-[#5C4E4A] cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={anyCheckedIn}
                          title={
                            anyCheckedIn
                              ? 'Undo attendee check-in before cancelling'
                              : 'Cancel RSVP'
                          }
                          onClick={() => {
                            setConfirmDeleteRsvpId(null);
                            setConfirmCancelRsvpId(rsvp.id);
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#5C4E4A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      ))}

                    {confirmDeleteRsvpId === rsvp.id ? (
                      <div className="flex items-center gap-2 rounded-full border border-[#6F3F47]/40 bg-[#FCF9F8] px-3 py-1">
                        <span className="text-xs text-[#6F3F47]">
                          Delete record?
                        </span>
                        <button
                          type="button"
                          disabled={busyId === rsvp.id}
                          onClick={() => void handleDeleteRsvp(rsvp.id)}
                          className="min-h-[32px] rounded-full bg-[#6F3F47] px-3 text-xs font-medium uppercase text-white cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRsvpId(null)}
                          className="min-h-[32px] rounded-full px-2.5 text-xs uppercase text-[#5C4E4A] cursor-pointer"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={anyCheckedIn}
                        title={
                          anyCheckedIn
                            ? 'Undo attendee check-in before removing record'
                            : 'Remove duplicate or invalid RSVP'
                        }
                        onClick={() => {
                          setConfirmCancelRsvpId(null);
                          setConfirmDeleteRsvpId(rsvp.id);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-3.5 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#5C4E4A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Attendee List & Check-In Controls */}
                <div className="mt-3 divide-y divide-[#7B5849]/10">
                  {attList.map((att) => {
                    const seat = seatByAttendeeId.get(att.id);
                    const table = seat ? tableById.get(seat.table_id) : undefined;
                    const zone = table ? zoneById.get(table.zone_id) : undefined;
                    return (
                      <div
                        key={att.id}
                        className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center"
                      >
                        <div>
                          <p className="text-sm font-medium text-[#1F1B1A]">
                            {att.full_name?.trim() ||
                              'Companion (Name not provided)'}{' '}
                            <span className="text-xs font-normal tracking-[0.1em] uppercase text-[#7B5849]">
                              · {att.is_primary ? 'Primary Guest' : 'Companion'}
                            </span>
                          </p>
                          {seat && (
                            <p className="text-xs text-[#5C4E4A] tabular-nums">
                              {`${zone ? `${zone.name} · ` : ''}${
                                table?.label ?? ''
                              } · Seat ${seat.seat_label}`}
                            </p>
                          )}
                        </div>

                        {isConfirmed && (
                          <button
                            type="button"
                            disabled={busyId === att.id}
                            onClick={() =>
                              void handleToggleCheckin(att.id, att.checked_in)
                            }
                            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium tracking-[0.12em] uppercase transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                              att.checked_in
                                ? 'border-[#7B5849]/35 bg-[#FCF9F8] text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47]'
                                : 'border-[#6F3F47] bg-[#6F3F47] text-white hover:bg-[#5B3239]'
                            }`}
                          >
                            {att.checked_in ? (
                              <>
                                <RotateCcw
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Checked In (Undo)</span>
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
              </article>
            );
          })}
        </div>
      )}

      {detailTargetRsvp && (
        <AdminGuestDetailModal
          rsvp={detailTargetRsvp}
          attendees={attendeesByRsvpId.get(detailTargetRsvp.id) ?? []}
          category={
            detailTargetRsvp.category_id
              ? categoryById.get(detailTargetRsvp.category_id) ?? null
              : null
          }
          seatsByAttendeeId={seatByAttendeeId}
          tableById={tableById}
          zoneById={zoneById}
          busyAttendeeId={busyId}
          onClose={() => {
            setDetailTargetId(null);
            onClearInitialInspect?.();
          }}
          onEdit={() => {
            const id = detailTargetRsvp.id;
            setDetailTargetId(null);
            onClearInitialInspect?.();
            setEditTargetId(id);
          }}
          onToggleCheckin={handleToggleCheckin}
        />
      )}

      {editTargetRsvp && (
        <AdminEditRsvpModal
          token={token}
          eventId={overview.event.id}
          rsvp={editTargetRsvp}
          attendees={attendeesByRsvpId.get(editTargetRsvp.id) ?? []}
          categories={overview.categories}
          onClose={() => setEditTargetId(null)}
          onSaved={onRefresh}
          onAuthExpired={onAuthExpired}
        />
      )}

      {reassignTarget && (
        <AdminReassignModal
          token={token}
          eventId={overview.event.id}
          rsvp={reassignTarget}
          attendees={attendeesByRsvpId.get(reassignTarget.id) ?? []}
          seats={overview.seats}
          tables={overview.tables}
          zones={overview.zones}
          onClose={() => setReassignTarget(null)}
          onReassigned={onRefresh}
          onAuthExpired={onAuthExpired}
        />
      )}
    </div>
  );
}
