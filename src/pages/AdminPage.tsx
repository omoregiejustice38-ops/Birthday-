import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { AdminDashboardOverviewTab } from '../components/admin/AdminDashboardOverviewTab';
import { AdminEventSettingsTab } from '../components/admin/AdminEventSettingsTab';
import { AdminOverviewAndGuestsTab } from '../components/admin/AdminOverviewAndGuestsTab';
import { AdminSeatingTab } from '../components/admin/AdminSeatingTab';
import {
  ApiRequestError,
  adminLoginApi,
  adminLogoutApi,
  fetchAdminAuthStatusApi,
  fetchAdminEventsApi,
  fetchAdminOverviewApi,
  type AdminEventOverview,
  type AdminEventRow,
  type AdminPrincipal,
} from '../services/rsvpApi';

interface AdminPageProps {
  brandTitle: string;
  onBackToInvitation: () => void;
}

type AdminTab = 'overview' | 'guests' | 'seating' | 'settings';

export function AdminPage({ brandTitle, onBackToInvitation }: AdminPageProps) {
  // Strictly in-memory session (never stored in localStorage/sessionStorage)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [adminPrincipal, setAdminPrincipal] = useState<AdminPrincipal | null>(
    null
  );

  // Shared-password login state
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Portal workspace state
  const [events, setEvents] = useState<AdminEventRow[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminEventOverview | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [inspectRsvpId, setInspectRsvpId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkAuthStatus() {
      setCheckingAuth(true);
      try {
        const res = await fetchAdminAuthStatusApi();
        if (!active) return;
        setPasswordConfigured(Boolean(res.passwordConfigured));
      } catch {
        if (!active) return;
        setPasswordConfigured(true);
      } finally {
        if (active) setCheckingAuth(false);
      }
    }
    void checkAuthStatus();
    return () => {
      active = false;
    };
  }, []);

  const clearSessionState = useCallback(() => {
    setAccessToken(null);
    setSessionExpiresAt(null);
    setAdminPrincipal(null);
    setEvents([]);
    setSelectedEventId(null);
    setOverview(null);
    setPassword('');
    setPortalError(null);
    setInspectRsvpId(null);
  }, []);

  const handleSignOut = useCallback(async () => {
    const tokenToRevoke = accessToken;
    clearSessionState();
    setLoginError(null);
    if (tokenToRevoke) {
      await adminLogoutApi(tokenToRevoke).catch(() => {});
    }
  }, [accessToken, clearSessionState]);

  const handleAuthExpired = useCallback(() => {
    clearSessionState();
    setLoginError(
      'Your administrator session has expired. Please enter the password again.'
    );
  }, [clearSessionState]);

  // Automatically sign out in-memory if the session expiration timestamp is reached
  useEffect(() => {
    if (!accessToken || !sessionExpiresAt) return;
    const msRemaining = sessionExpiresAt * 1000 - Date.now();
    if (msRemaining <= 0) {
      handleAuthExpired();
      return;
    }
    const timer = window.setTimeout(handleAuthExpired, msRemaining);
    return () => window.clearTimeout(timer);
  }, [accessToken, sessionExpiresAt, handleAuthExpired]);

  const loadOverview = useCallback(
    async (token: string, eventId: string) => {
      setLoadingOverview(true);
      setPortalError(null);
      try {
        const data = await fetchAdminOverviewApi(token, eventId);
        setOverview(data);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          handleAuthExpired();
          return;
        }
        setPortalError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load event overview.'
        );
      } finally {
        setLoadingOverview(false);
      }
    },
    [handleAuthExpired]
  );

  const loadEventsAndInitialOverview = useCallback(
    async (token: string, preferredEventId?: string) => {
      setLoadingEvents(true);
      setPortalError(null);
      try {
        const res = await fetchAdminEventsApi(token);
        const list = res.events ?? [];
        setEvents(list);
        const target =
          (preferredEventId && list.find((e) => e.id === preferredEventId)) ??
          list.find((e) => e.slug === 'forever-queen-70th') ??
          list[0] ??
          null;
        if (target) {
          setSelectedEventId(target.id);
          await loadOverview(token, target.id);
        } else {
          setSelectedEventId(null);
          setOverview(null);
        }
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 401) {
          handleAuthExpired();
          return;
        }
        setPortalError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to load assigned events.'
        );
      } finally {
        setLoadingEvents(false);
      }
    },
    [handleAuthExpired, loadOverview]
  );

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!password) {
      setLoginError('Enter the shared administrator password.');
      return;
    }

    setSigningIn(true);
    try {
      const res = await adminLoginApi(password);
      setAccessToken(res.accessToken);
      setSessionExpiresAt(res.expiresAt ?? null);
      setAdminPrincipal(res.admin);
      setPassword('');
      await loadEventsAndInitialOverview(res.accessToken);
    } catch (err) {
      setLoginError(
        err instanceof ApiRequestError
          ? err.message
          : 'Unable to sign in right now.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  useEffect(() => {
    if (!accessToken || !selectedEventId) return;
    if (overview && overview.event.id === selectedEventId) return;
    void loadOverview(accessToken, selectedEventId);
  }, [accessToken, selectedEventId, overview, loadOverview]);

  const handleRefresh = useCallback(async () => {
    if (!accessToken) return;
    await loadEventsAndInitialOverview(
      accessToken,
      selectedEventId ?? undefined
    );
  }, [accessToken, selectedEventId, loadEventsAndInitialOverview]);

  // --- Unauthenticated Shared-Password Sign-In Screen ---
  if (!accessToken || !adminPrincipal) {
    return (
      <div
        style={{
          backgroundImage:
            'radial-gradient(circle at 86% 12%, rgba(216, 178, 176, 0.2) 0%, transparent 42%), radial-gradient(circle at 12% 70%, rgba(224, 196, 186, 0.18) 0%, transparent 44%)',
        }}
        className="min-h-[100dvh] w-full bg-[#FCF9F8] text-[#1F1B1A] safe-area-inset"
      >
        <main className="mx-auto flex w-full max-w-md flex-col px-5 py-10 sm:px-8 sm:py-16">
          <div>
            <button
              type="button"
              onClick={onBackToInvitation}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7B5849]/25 bg-white/80 px-5 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] transition-colors hover:border-[#6F3F47] hover:bg-white cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Invitation</span>
            </button>
          </div>

          <header className="mt-8 border-b border-[#7B5849]/20 pb-5">
            <p className="text-xs font-medium tracking-[0.32em] uppercase text-[#7B5849]">
              {brandTitle} Host Portal
            </p>
            <h1 className="mt-2 font-serif text-3xl font-medium tracking-tight text-[#1F1B1A]">
              Host Sign-In
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5C4E4A]">
              Enter the shared administrator password to view guest attendance,
              relationships, and celebration settings.
            </p>
          </header>

          {checkingAuth ? (
            <div className="mt-6 rounded-3xl border border-[#7B5849]/20 bg-white p-8 text-center text-sm text-[#5C4E4A]">
              Preparing host sign-in…
            </div>
          ) : (
            <form
              onSubmit={handleLoginSubmit}
              className="mt-6 space-y-5 rounded-3xl border border-[#7B5849]/25 bg-white p-6 shadow-[0_16px_40px_rgba(31,27,26,0.05)] sm:p-8"
            >
              {!passwordConfigured && (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#7B5849]/40 bg-[#FCF9F8] p-3.5 text-xs leading-relaxed text-[#5C4E4A]"
                >
                  Server environment variable{' '}
                  <code className="font-semibold text-[#1F1B1A]">
                    ADMIN_PASSWORD
                  </code>{' '}
                  is not configured yet. Set it in your deployment environment
                  variables to enable host sign-in.
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-login-password"
                  className="block text-xs font-medium tracking-[0.16em] uppercase text-[#5C4E4A]"
                >
                  Administrator Password
                </label>
                <input
                  id="admin-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter host password"
                  className="mt-2 w-full min-h-[46px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-4 py-2.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:bg-white focus:outline-none"
                />
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-[#6F3F47]/40 bg-[#6F3F47]/5 p-3.5 text-sm text-[#6F3F47]"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p>{loginError}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn || !passwordConfigured}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#6F3F47] px-6 py-3 text-xs font-medium tracking-[0.2em] uppercase text-white transition-colors hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{signingIn ? 'Verifying Password…' : 'Sign In'}</span>
              </button>
            </form>
          )}
        </main>
      </div>
    );
  }

  const confirmedRsvpsList = (overview?.rsvps ?? []).filter(
    (r) => r.status === 'confirmed'
  );
  const totalRegisteredGuests =
    overview?.metrics.totalRegisteredGuests ??
    confirmedRsvpsList.reduce((sum, r) => sum + Number(r.party_size ?? 0), 0);
  const confirmedSubmissions =
    overview?.metrics.confirmedRsvps ?? confirmedRsvpsList.length;
  const soloAttendanceCount =
    overview?.metrics.soloRsvps ??
    confirmedRsvpsList.filter((r) => Number(r.party_size) === 1).length;
  const withCompanionCount =
    overview?.metrics.withCompanionRsvps ??
    confirmedRsvpsList.filter((r) => Number(r.party_size) === 2).length;
  const totalCompanionAttendees =
    overview?.metrics.totalCompanionAttendees ?? withCompanionCount;
  const checkedInAttendees = overview?.metrics.checkedInAttendees ?? 0;
  const awaitingCheckinAttendees =
    overview?.metrics.awaitingCheckinAttendees ??
    Math.max(0, totalRegisteredGuests - checkedInAttendees);
  const remainingCapacity =
    overview?.metrics.remainingCapacity ??
    (overview
      ? Math.max(0, overview.metrics.totalCapacity - totalRegisteredGuests)
      : 0);

  // --- Authenticated Admin Workspace ---
  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'guests', label: 'Guests & Attendance' },
    { id: 'seating', label: 'Seating & Zones' },
    { id: 'settings', label: 'Event Settings' },
  ];

  return (
    <div className="min-h-[100dvh] w-full bg-[#FCF9F8] text-[#1F1B1A] safe-area-inset">
      {/* Top Administrative Bar */}
      <header className="border-b border-[#7B5849]/20 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col justify-between gap-4 px-5 py-5 sm:flex-row sm:items-center sm:px-8">
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                onClick={onBackToInvitation}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] transition-colors hover:bg-[#FCF9F8] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Invitation</span>
              </button>
              <span aria-hidden="true" className="text-[#7B5849]/40">
                /
              </span>
              <span className="text-xs tracking-[0.22em] uppercase text-[#7B5849]">
                {brandTitle} Admin Portal
              </span>
            </div>

            <h1 className="mt-1.5 font-serif text-2xl font-medium text-[#1F1B1A] sm:text-3xl">
              {overview?.event.name ?? 'Celebration Operations'}
            </h1>
            <p className="mt-0.5 text-xs text-[#5C4E4A]">
              Signed in as {adminPrincipal.fullName}
              {adminPrincipal.isSuperAdmin ? ' · Host Admin' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {events.length > 1 && (
              <select
                aria-label="Select event"
                value={selectedEventId ?? ''}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="min-h-[44px] rounded-full border border-[#7B5849]/30 bg-[#FCF9F8] px-4 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} ({ev.status})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={loadingEvents || loadingOverview}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 bg-white px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#1F1B1A] transition-colors hover:border-[#6F3F47] hover:text-[#6F3F47] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  loadingEvents || loadingOverview ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#7B5849]/30 bg-white px-5 py-2 text-xs font-medium tracking-[0.14em] uppercase text-[#6F3F47] transition-colors hover:border-[#6F3F47] cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 py-6 sm:px-8 sm:py-8">
        {portalError && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-[#6F3F47]/40 bg-white p-4 text-sm text-[#6F3F47]"
          >
            {portalError}
          </div>
        )}

        {!overview && (loadingEvents || loadingOverview) ? (
          <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-10 text-center text-sm text-[#5C4E4A]">
            Loading live celebration data from Supabase…
          </div>
        ) : !overview ? (
          <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-10 text-center">
            <p className="font-serif text-xl text-[#1F1B1A]">
              No accessible events found for this administrator account.
            </p>
            <p className="mt-1 text-sm text-[#5C4E4A]">
              Ask the primary host administrator to assign you to the event in{' '}
              <code>event_admins</code>.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Host Attendance, Companion & Check-In KPI Grid */}
            <section
              aria-label="Live RSVP Attendance Statistics"
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7"
            >
              <div className="rounded-2xl border border-[#6F3F47]/25 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  Total Attendees
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#6F3F47] tabular-nums">
                  {totalRegisteredGuests}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A]">
                  Registered people
                </p>
              </div>
              <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  RSVP Submissions
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {confirmedSubmissions}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A]">
                  Confirmed records
                </p>
              </div>
              <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  Attending Alone
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {soloAttendanceCount}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A]">
                  Solo RSVPs
                </p>
              </div>
              <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  With Companion
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {withCompanionCount}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A]">
                  2-guest RSVPs
                </p>
              </div>
              <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  Companions
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {totalCompanionAttendees}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A]">
                  Accompanying guests
                </p>
              </div>
              <div className="rounded-2xl border border-[#7B5849]/20 bg-white p-4">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  Checked In
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {checkedInAttendees}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A] tabular-nums">
                  {awaitingCheckinAttendees} awaiting
                </p>
              </div>
              <div className="col-span-2 rounded-2xl border border-[#7B5849]/20 bg-white p-4 sm:col-span-1">
                <p className="text-[11px] tracking-[0.14em] uppercase text-[#7B5849]">
                  Spots Left
                </p>
                <p className="mt-1 font-serif text-3xl font-medium text-[#1F1B1A] tabular-nums">
                  {remainingCapacity}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C4E4A] tabular-nums">
                  Of {overview.metrics.totalCapacity} limit
                </p>
              </div>
            </section>

            {/* Primary Navigation Tabs */}
            <nav
              aria-label="Admin Portal Sections"
              className="flex gap-2 overflow-x-auto pb-1"
            >
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[44px] shrink-0 rounded-full border px-5 py-2.5 text-xs font-medium tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-[#6F3F47] bg-[#6F3F47] text-white'
                        : 'border-[#7B5849]/25 bg-white text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#1F1B1A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* Active Tab Content */}
            {activeTab === 'overview' && (
              <AdminDashboardOverviewTab
                overview={overview}
                onOpenGuestRegister={() => setActiveTab('guests')}
                onInspectRsvp={(rsvp) => {
                  setInspectRsvpId(rsvp.id);
                  setActiveTab('guests');
                }}
                onOpenSettings={() => setActiveTab('settings')}
              />
            )}

            {activeTab === 'guests' && (
              <AdminOverviewAndGuestsTab
                token={accessToken}
                overview={overview}
                initialInspectRsvpId={inspectRsvpId}
                onClearInitialInspect={() => setInspectRsvpId(null)}
                onRefresh={handleRefresh}
                onAuthExpired={handleAuthExpired}
              />
            )}

            {activeTab === 'seating' && (
              <AdminSeatingTab
                token={accessToken}
                overview={overview}
                onRefresh={handleRefresh}
                onAuthExpired={handleAuthExpired}
              />
            )}

            {activeTab === 'settings' && (
              <AdminEventSettingsTab
                key={overview.event.id}
                token={accessToken}
                admin={adminPrincipal}
                overview={overview}
                onRefresh={handleRefresh}
                onSelectEventId={(id) => setSelectedEventId(id)}
                onAuthExpired={handleAuthExpired}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
