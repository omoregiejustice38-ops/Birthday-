import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabaseBrowser } from '../lib/supabase';

type EventRow = { id: string; name: string; slug: string; status: string };
type Overview = {
  event: { id: string; name: string; status: string };
  metrics: Record<string, number>;
  rsvps: Array<Record<string, unknown>>;
  attendees: Array<Record<string, unknown>>;
  vouchers: Array<Record<string, unknown>>;
  eligibilityRecords: Array<Record<string, unknown>>;
};

const API = '/api/admin';

export function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventId, setEventId] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const request = useCallback(async (path: string, token: string) => {
    const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Request failed.');
    return body;
  }, []);

  const loadEvents = useCallback(async (current: Session) => {
    const body = await request(`${API}/events`, current.access_token);
    const rows = (body.events ?? []) as EventRow[];
    setEvents(rows);
    if (rows.length) {
      setEventId(rows[0].id);
      const detail = await request(`${API}/events/${rows[0].id}/overview`, current.access_token);
      setOverview(detail as Overview);
    }
  }, [request]);

  useEffect(() => {
    if (!supabaseBrowser) return;
    let active = true;
    supabaseBrowser.auth.getSession().then(async ({ data }) => {
      if (!active || !data.session) return;
      setSession(data.session);
      try { await loadEvents(data.session); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load dashboard.'); }
    });
    const { data: listener } = supabaseBrowser.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [loadEvents]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!supabaseBrowser) { setError('Admin sign-in is not configured for this deployment.'); return; }
    setBusy(true); setError('');
    const { data, error: authError } = await supabaseBrowser.auth.signInWithPassword({ email: email.trim(), password });
    if (authError || !data.session) {
      setError(authError?.message || 'Unable to sign in.');
      setBusy(false);
      return;
    }
    setSession(data.session);
    try { await loadEvents(data.session); } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load dashboard.'); }
    setBusy(false);
  }

  async function selectEvent(id: string) {
    if (!session) return;
    setEventId(id); setBusy(true); setError('');
    try {
      const detail = await request(`${API}/events/${id}/overview`, session.access_token);
      setOverview(detail as Overview);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load event.'); }
    setBusy(false);
  }

  async function signOut() {
    await supabaseBrowser?.auth.signOut();
    setSession(null); setEvents([]); setOverview(null);
  }

  if (!supabaseBrowser) return <main className="min-h-screen bg-[#f8f5f1] p-6 text-[#29221e]"><h1 className="font-serif text-3xl">Forever Queen Admin</h1><p className="mt-3">Admin authentication is not configured for this preview. The public Supabase URL and publishable key must be provided as VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.</p></main>;

  return <main className="min-h-screen bg-[#f8f5f1] px-4 py-8 text-[#29221e] sm:px-8">
    <div className="mx-auto max-w-6xl">
      <header className="flex items-center justify-between border-b border-[#bba98e]/40 pb-5">
        <div><p className="text-xs tracking-[.28em] text-[#876a4c]">FOREVER QUEEN · EVENT MANAGEMENT</p><h1 className="mt-2 font-serif text-3xl">Admin Portal</h1></div>
        {session && <button onClick={signOut} className="rounded-full border border-[#876a4c]/40 px-4 py-2 text-sm">Sign out</button>}
      </header>
      {!session ? <form onSubmit={signIn} className="mx-auto mt-16 max-w-md rounded-2xl border border-[#bba98e]/40 bg-white p-6 shadow-sm">
        <h2 className="font-serif text-2xl">Administrator sign in</h2>
        <p className="mt-2 text-sm text-[#71645b]">Access is restricted to provisioned event administrators.</p>
        <label className="mt-6 block text-sm">Email<input autoComplete="username" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-2 w-full rounded-lg border border-[#cfc3b5] p-3" /></label>
        <label className="mt-4 block text-sm">Password<input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className="mt-2 w-full rounded-lg border border-[#cfc3b5] p-3" /></label>
        <button disabled={busy} className="mt-6 w-full rounded-lg bg-[#6f3f47] p-3 text-white disabled:opacity-50">{busy?'Signing in…':'Sign in'}</button>
      </form> : <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl">Event overview</h2><select value={eventId} onChange={e=>void selectEvent(e.target.value)} className="rounded-lg border border-[#cfc3b5] bg-white p-3">{events.map(ev=><option key={ev.id} value={ev.id}>{ev.name}</option>)}</select></div>
        {!events.length ? <p className="mt-8 rounded-xl bg-white p-6">No events are assigned to this administrator.</p> : overview && <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries(overview.metrics).map(([key,value])=><article key={key} className="rounded-xl border border-[#bba98e]/30 bg-white p-4"><p className="text-xs capitalize text-[#75685d]">{key.replace(/([A-Z])/g,' $1')}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></article>)}</div>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">RSVP registrations</h3><div className="mt-4 space-y-3">{overview.rsvps.map((r,i)=><div key={String(r.id??i)} className="border-b border-[#eee5dc] pb-3 text-sm"><p className="font-medium">{String(r.rsvp_reference??'Registration')}</p><p className="text-[#75685d]">{String(r.primary_email??'No email supplied')} · {String(r.party_size??'')} guest(s) · {String(r.status??'')}</p></div>)}{!overview.rsvps.length&&<p className="text-sm text-[#75685d]">No registrations yet.</p>}</div></section>
            <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">Invitation codes</h3><p className="mt-2 text-sm text-[#75685d]">Active and revoked invitation records are listed here. Code creation and distribution remain admin-managed.</p><div className="mt-4 space-y-3">{overview.eligibilityRecords.map((r,i)=><div key={String(r.id??i)} className="border-b border-[#eee5dc] pb-3 text-sm"><p className="font-medium">{String(r.invitation_code??'Invitation')}</p><p className="text-[#75685d]">{String(r.guest_name??'')} · {r.is_eligible?'Eligible':'Revoked'} · max {String(r.max_allowed_guests??'')} guest(s)</p></div>)}{!overview.eligibilityRecords.length&&<p className="text-sm text-[#75685d]">No invitation codes have been created.</p>}</div></section>
            <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5 lg:col-span-2"><h3 className="font-serif text-xl">Vouchers & attendance</h3><div className="mt-4 grid gap-3 sm:grid-cols-2">{overview.vouchers.map((v,i)=><div key={String(v.id??i)} className="rounded-lg bg-[#f8f5f1] p-3 text-sm"><p className="font-semibold">{String(v.voucher_code??'Voucher')}</p><p className="text-[#75685d]">{String(v.status??'')} · {String(v.rsvp_reference??'')}</p></div>)}{!overview.vouchers.length&&<p className="text-sm text-[#75685d]">No vouchers issued yet.</p>}</div></section>
          </div>
        </>}
      </section>}
      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </div>
  </main>;
}
