import { useMemo } from 'react';
import { ArrowRight, CheckCircle2, Clock, Users } from 'lucide-react';
import type { AdminEventOverview, AdminRsvpRow } from '../../services/rsvpApi';

interface AdminDashboardOverviewTabProps {
  overview: AdminEventOverview;
  onOpenGuestRegister: () => void;
  onInspectRsvp: (rsvp: AdminRsvpRow) => void;
  onOpenSettings: () => void;
}

export function AdminDashboardOverviewTab({
  overview,
  onOpenGuestRegister,
  onInspectRsvp,
  onOpenSettings,
}: AdminDashboardOverviewTabProps) {
  const { metrics } = overview;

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

  const recentSubmissions = useMemo(
    () =>
      overview.rsvps
        .filter((r) => r.status === 'confirmed')
        .slice()
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
        .slice(0, 6),
    [overview.rsvps]
  );

  const capacityPct = Math.min(
    100,
    Math.round(
      (metrics.totalRegisteredGuests / Math.max(1, metrics.totalCapacity)) * 100
    )
  );
  const checkinPct =
    metrics.totalRegisteredGuests > 0
      ? Math.min(
          100,
          Math.round(
            (metrics.checkedInAttendees / metrics.totalRegisteredGuests) * 100
          )
        )
      : 0;
  const rsvpOpen = overview.settings?.rsvp_open ?? true;

  return (
    <div className="space-y-6">
      {/* Attendance & Capacity Summary Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Capacity & RSVP Intake */}
        <section className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium tracking-[0.2em] uppercase text-[#7B5849]">
                Registration Status
              </p>
              <h2 className="mt-1 font-serif text-xl font-medium text-[#1F1B1A]">
                Capacity &amp; Intake Overview
              </h2>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className={`rounded-full border px-4 py-1.5 text-xs font-medium tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                rsvpOpen
                  ? 'border-[#6F3F47]/35 bg-[#6F3F47]/10 text-[#6F3F47] hover:bg-[#6F3F47] hover:text-white'
                  : 'border-[#7B5849]/35 bg-[#FCF9F8] text-[#5C4E4A] hover:border-[#6F3F47]'
              }`}
            >
              {rsvpOpen ? 'RSVP Open' : 'RSVP Closed'}
            </button>
          </div>

          <div className="mt-5 space-y-2">
            <div className="flex items-baseline justify-between text-xs text-[#5C4E4A] tabular-nums">
              <span>
                <strong className="font-semibold text-[#1F1B1A]">
                  {metrics.totalRegisteredGuests}
                </strong>{' '}
                registered attendees of{' '}
                <strong className="font-semibold text-[#1F1B1A]">
                  {metrics.totalCapacity}
                </strong>{' '}
                total capacity
              </span>
              <span className="font-medium text-[#6F3F47]">{capacityPct}%</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full border border-[#7B5849]/15 bg-[#FCF9F8]">
              <div
                className="h-full rounded-full bg-[#6F3F47] transition-all"
                style={{ width: `${capacityPct}%` }}
              />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-3">
              <p className="text-[11px] tracking-[0.12em] uppercase text-[#7B5849]">
                Solo RSVPs
              </p>
              <p className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
                {metrics.soloRsvps}
              </p>
            </div>
            <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-3">
              <p className="text-[11px] tracking-[0.12em] uppercase text-[#7B5849]">
                With Companion
              </p>
              <p className="mt-1 font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
                {metrics.withCompanionRsvps}
              </p>
            </div>
            <div className="rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-3">
              <p className="text-[11px] tracking-[0.12em] uppercase text-[#7B5849]">
                Spots Left
              </p>
              <p className="mt-1 font-serif text-2xl font-medium text-[#6F3F47] tabular-nums">
                {metrics.remainingCapacity}
              </p>
            </div>
          </div>
        </section>

        {/* Event-Day Check-In Progress */}
        <section className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium tracking-[0.2em] uppercase text-[#7B5849]">
                Celebration Day Attendance
              </p>
              <h2 className="mt-1 font-serif text-xl font-medium text-[#1F1B1A]">
                Guest Check-In Summary
              </h2>
            </div>

            <button
              type="button"
              onClick={onOpenGuestRegister}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 px-4 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#6F3F47] transition-colors hover:border-[#6F3F47] hover:bg-[#FCF9F8] cursor-pointer"
            >
              <span>Manage Register</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 space-y-2">
            <div className="flex items-baseline justify-between text-xs text-[#5C4E4A] tabular-nums">
              <span>
                <strong className="font-semibold text-[#1F1B1A]">
                  {metrics.checkedInAttendees}
                </strong>{' '}
                checked in out of{' '}
                <strong className="font-semibold text-[#1F1B1A]">
                  {metrics.totalRegisteredGuests}
                </strong>{' '}
                registered people
              </span>
              <span className="font-medium text-[#6F3F47]">{checkinPct}%</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full border border-[#7B5849]/15 bg-[#FCF9F8]">
              <div
                className="h-full rounded-full bg-[#7B5849] transition-all"
                style={{ width: `${checkinPct}%` }}
              />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="flex items-center gap-3 rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-3.5">
              <CheckCircle2
                className="h-5 w-5 shrink-0 text-[#6F3F47]"
                aria-hidden="true"
              />
              <div>
                <p className="text-[11px] tracking-[0.12em] uppercase text-[#7B5849]">
                  Checked In
                </p>
                <p className="font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
                  {metrics.checkedInAttendees}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#7B5849]/15 bg-[#FCF9F8] p-3.5">
              <Clock
                className="h-5 w-5 shrink-0 text-[#7B5849]"
                aria-hidden="true"
              />
              <div>
                <p className="text-[11px] tracking-[0.12em] uppercase text-[#7B5849]">
                  Awaiting Arrival
                </p>
                <p className="font-serif text-2xl font-medium text-[#1F1B1A] tabular-nums">
                  {metrics.awaitingCheckinAttendees}
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Relationship / Category Breakdown */}
      <section className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2 border-b border-[#7B5849]/15 pb-3.5">
          <Users className="h-4 w-4 text-[#6F3F47]" aria-hidden="true" />
          <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
            Breakdown by Relationship to the Celebrant
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {(metrics.categoryBreakdown ?? []).map((item) => {
            const sharePct =
              metrics.totalRegisteredGuests > 0
                ? Math.round(
                    (item.attendees / metrics.totalRegisteredGuests) * 100
                  )
                : 0;

            return (
              <div
                key={item.categoryId}
                className="rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] p-4"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#6F3F47]">
                    {item.label}
                  </p>
                  <span className="text-xs text-[#7B5849] tabular-nums">
                    {sharePct}%
                  </span>
                </div>
                <p className="mt-1.5 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {item.attendees}
                </p>
                <p className="mt-0.5 text-xs text-[#5C4E4A] tabular-nums">
                  {item.submissions} {item.submissions === 1 ? 'RSVP' : 'RSVPs'} ·{' '}
                  {item.checkedIn} checked in
                </p>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full rounded-full bg-[#6F3F47]"
                    style={{ width: `${sharePct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Most Recent RSVP Submissions */}
      <section className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#7B5849]/15 pb-3.5">
          <div>
            <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
              Most Recent RSVP Submissions
            </h2>
            <p className="mt-0.5 text-xs text-[#5C4E4A]">
              Latest confirmed registrations received directly from Supabase.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenGuestRegister}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#6F3F47] px-4 py-1.5 text-xs font-medium tracking-[0.14em] uppercase text-[#6F3F47] transition-colors hover:bg-[#6F3F47] hover:text-white cursor-pointer"
          >
            <span>View Full Guest List</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {recentSubmissions.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#5C4E4A]">
            No confirmed guest RSVPs recorded yet. New submissions will appear
            here automatically.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-[#7B5849]/15">
            {recentSubmissions.map((rsvp) => {
              const attList = attendeesByRsvpId.get(rsvp.id) ?? [];
              const primary =
                attList.find((a) => a.is_primary) ?? attList[0] ?? null;
              const companion = attList.find((a) => !a.is_primary) ?? null;
              const category = rsvp.category_id
                ? categoryById.get(rsvp.category_id)
                : null;
              const checkedCount = attList.filter((a) => a.checked_in).length;

              return (
                <div
                  key={rsvp.id}
                  className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="font-serif text-lg font-medium text-[#1F1B1A]">
                        {primary?.full_name?.trim() || 'Guest'}
                      </p>
                      <span className="text-xs font-medium tracking-[0.12em] uppercase text-[#6F3F47]">
                        ·{' '}
                        {rsvp.party_size === 2
                          ? 'With Companion (2)'
                          : 'Attending Alone (1)'}
                      </span>
                      {category && (
                        <span className="text-xs tracking-[0.12em] uppercase text-[#7B5849]">
                          · {category.label}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#5C4E4A]">
                      {rsvp.primary_email}
                      {rsvp.primary_phone ? ` · ${rsvp.primary_phone}` : ''}
                      {rsvp.party_size === 2
                        ? ` · Companion: ${
                            companion?.full_name?.trim() || 'Name not provided'
                          }`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right">
                      <p className="text-xs font-medium text-[#1F1B1A] tabular-nums">
                        {checkedCount}/{attList.length || rsvp.party_size} checked
                        in
                      </p>
                      <p className="text-[11px] text-[#7B5849] tabular-nums">
                        {new Date(rsvp.created_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectRsvp(rsvp)}
                      className="min-h-[38px] rounded-full border border-[#7B5849]/30 px-4 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#1F1B1A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer"
                    >
                      Details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
