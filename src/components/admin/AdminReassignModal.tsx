import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  ApiRequestError,
  reassignRsvpSeatsApi,
  type AdminAttendeeRow,
  type AdminRsvpRow,
  type AdminSeatRow,
  type AdminSeatingTable,
  type AdminSeatingZone,
} from '../../services/rsvpApi';

interface AdminReassignModalProps {
  token: string;
  eventId: string;
  rsvp: AdminRsvpRow;
  attendees: AdminAttendeeRow[];
  seats: AdminSeatRow[];
  tables: AdminSeatingTable[];
  zones: AdminSeatingZone[];
  onClose: () => void;
  onReassigned: () => Promise<void>;
  onAuthExpired: () => void;
}

export function AdminReassignModal({
  token,
  eventId,
  rsvp,
  attendees,
  seats,
  tables,
  zones,
  onClose,
  onReassigned,
  onAuthExpired,
}: AdminReassignModalProps) {
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requiredCount = attendees.length || rsvp.party_size;

  const zoneById = useMemo(
    () => new Map(zones.map((z) => [z.id, z])),
    [zones]
  );

  const activeTables = useMemo(
    () =>
      tables.filter((t) => {
        if (!t.is_active) return false;
        const zone = zoneById.get(t.zone_id);
        return zone ? zone.is_active : true;
      }),
    [tables, zoneById]
  );

  const availableSeatsByTable = useMemo(() => {
    const map = new Map<string, AdminSeatRow[]>();
    for (const s of seats) {
      if (s.status !== 'available') continue;
      const list = map.get(s.table_id) ?? [];
      list.push(s);
      map.set(s.table_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.seat_number - b.seat_number);
    }
    return map;
  }, [seats]);

  const currentSeats = useMemo(
    () =>
      seats
        .filter((s) => s.rsvp_id === rsvp.id)
        .sort((a, b) => a.seat_number - b.seat_number),
    [seats, rsvp.id]
  );

  const toggleSeat = (seatId: string) => {
    setError(null);
    setSelectedSeatIds((prev) => {
      if (prev.includes(seatId)) {
        return prev.filter((id) => id !== seatId);
      }
      if (prev.length >= requiredCount) {
        return [...prev.slice(1), seatId];
      }
      return [...prev, seatId];
    });
  };

  const handleConfirm = async () => {
    if (selectedSeatIds.length !== requiredCount) {
      setError(
        `Select exactly ${requiredCount} available seat(s) to match this party.`
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await reassignRsvpSeatsApi(token, eventId, rsvp.id, selectedSeatIds);
      await onReassigned();
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to reassign seats.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reassign-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B1A]/50 p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#7B5849]/30 bg-[#FCF9F8] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#7B5849]/20 bg-white px-5 py-4 sm:px-6">
          <div>
            <p className="text-[11px] tracking-[0.2em] uppercase text-[#7B5849]">
              Reserve-First Seat Reassignment
            </p>
            <h3
              id="reassign-dialog-title"
              className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A]"
            >
              Reassign {rsvp.rsvp_reference}
            </h3>
            <p className="mt-0.5 text-xs text-[#5C4E4A] tabular-nums">
              Current seats:{' '}
              {currentSeats.length > 0
                ? currentSeats.map((s) => s.seat_label).join(', ')
                : 'None'}{' '}
              · Select {requiredCount} replacement{' '}
              {requiredCount === 1 ? 'seat' : 'seats'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reassignment dialog"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#5C4E4A] hover:bg-[#FCF9F8] hover:text-[#1F1B1A] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="mb-4 rounded-2xl border border-[#7B5849]/20 bg-white p-3.5 text-xs text-[#5C4E4A]">
            Attendees in order:{' '}
            {attendees
              .slice()
              .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
              .map((a, idx) => `${idx + 1}. ${a.full_name?.trim() || 'Accompanying Guest'}`)
              .join(' · ')}
          </div>

          {activeTables.length === 0 ? (
            <p className="text-sm text-[#5C4E4A]">
              No active tables with available seats exist yet.
            </p>
          ) : (
            <div className="space-y-4">
              {activeTables.map((table) => {
                const avail = availableSeatsByTable.get(table.id) ?? [];
                const zone = zoneById.get(table.zone_id);
                return (
                  <div
                    key={table.id}
                    className="rounded-2xl border border-[#7B5849]/20 bg-white p-4"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#1F1B1A]">
                        {zone ? `${zone.name} · ` : ''}
                        {table.label} ({table.table_code})
                      </p>
                      <span className="text-xs text-[#5C4E4A] tabular-nums">
                        {avail.length} available
                      </span>
                    </div>

                    {avail.length === 0 ? (
                      <p className="mt-2 text-xs italic text-[#5C4E4A]">
                        No available seats at this table.
                      </p>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {avail.map((seat) => {
                          const selectedIndex = selectedSeatIds.indexOf(
                            seat.id
                          );
                          const isSelected = selectedIndex >= 0;
                          return (
                            <button
                              key={seat.id}
                              type="button"
                              onClick={() => toggleSeat(seat.id)}
                              className={`min-h-[40px] rounded-xl border px-3 py-1.5 font-mono text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                                isSelected
                                  ? 'border-[#6F3F47] bg-[#6F3F47] text-white'
                                  : 'border-[#7B5849]/30 bg-[#FCF9F8] text-[#1F1B1A] hover:border-[#6F3F47]'
                              }`}
                            >
                              {seat.seat_label}
                              {isSelected ? ` (#${selectedIndex + 1})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-[#6F3F47]">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-[#7B5849]/20 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs text-[#5C4E4A] tabular-nums">
            Selected: {selectedSeatIds.length} / {requiredCount}
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-full border border-[#7B5849]/35 px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#5C4E4A] hover:text-[#1F1B1A] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || selectedSeatIds.length !== requiredCount}
              onClick={() => void handleConfirm()}
              className="min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2 text-xs font-medium tracking-[0.14em] uppercase text-white hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Reassigning…' : 'Confirm Reassignment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
