import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabaseBrowser } from '../lib/supabase';

type EventRow = { id: string; name: string; slug: string; status: string };
type Overview = {
  event: { id: string; name: string; status: string };
  metrics: Record<string, number>;
  zones: Array<{id:string;name:string;slug:string}>;
  tables: Array<{id:string;zone_id:string;table_code:string;label:string;capacity:number}>;
  categories: Array<{id:string;code:string;label:string}>;
  rsvps: Array<Record<string, unknown>>;
  attendees: Array<Record<string, unknown>>;
  vouchers: Array<Record<string, unknown>>;
  eligibilityRecords: Array<Record<string, unknown>>;
};
const API = '/api/admin';

export function AdminPage() {
  const [session,setSession]=useState<Session|null>(null);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [events,setEvents]=useState<EventRow[]>([]);
  const [eventId,setEventId]=useState('');
  const [overview,setOverview]=useState<Overview|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [zoneName,setZoneName]=useState('');
  const [zoneSlug,setZoneSlug]=useState('');
  const [tableCode,setTableCode]=useState('');
  const [tableLabel,setTableLabel]=useState('');
  const [tableCapacity,setTableCapacity]=useState('10');
  const [tableZone,setTableZone]=useState('');
  const [categoryCode,setCategoryCode]=useState('');
  const [categoryLabel,setCategoryLabel]=useState('');
  const [guestName,setGuestName]=useState('');
  const [invitationCode,setInvitationCode]=useState('');
  const [guestLimit,setGuestLimit]=useState<1|2>(2);
  const [invitationCategory,setInvitationCategory]=useState('');

  const request=useCallback(async(path:string,token:string,method='GET',payload?:Record<string,unknown>)=>{
    const response=await fetch(path,{method,headers:{Authorization:`Bearer ${token}`,'content-type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||body.message||'Request failed.');
    return body;
  },[]);
  const loadOverview=useCallback(async(id:string,current:Session)=>{
    const detail=await request(`${API}/events/${id}/overview`,current.access_token);
    setOverview(detail as Overview);
  },[request]);
  const loadEvents=useCallback(async(current:Session)=>{
    const body=await request(`${API}/events`,current.access_token);
    const rows=(body.events??[]) as EventRow[];
    setEvents(rows);
    if(rows.length){setEventId(rows[0].id);await loadOverview(rows[0].id,current);}
  },[loadOverview,request]);

  useEffect(()=>{
    if(!supabaseBrowser)return;
    let active=true;
    supabaseBrowser.auth.getSession().then(async({data})=>{
      if(!active||!data.session)return;
      setSession(data.session);
      try{await loadEvents(data.session);}catch(e){setError(e instanceof Error?e.message:'Unable to load dashboard.');}
    });
    const {data:listener}=supabaseBrowser.auth.onAuthStateChange((_event,next)=>{if(active)setSession(next);});
    return()=>{active=false;listener.subscription.unsubscribe();};
  },[loadEvents]);

  async function signIn(event:FormEvent){
    event.preventDefault();if(!supabaseBrowser)return;
    setBusy(true);setError('');
    const {data,error:authError}=await supabaseBrowser.auth.signInWithPassword({email:email.trim(),password});
    if(authError||!data.session){setError(authError?.message||'Unable to sign in.');setBusy(false);return;}
    setSession(data.session);
    try{await loadEvents(data.session);}catch(e){setError(e instanceof Error?e.message:'Unable to load dashboard.');}
    setBusy(false);
  }
  async function refresh(){
    if(!session||!eventId)return;
    setBusy(true);setError('');
    try{await loadOverview(eventId,session);}catch(e){setError(e instanceof Error?e.message:'Unable to refresh event.');}
    setBusy(false);
  }
  async function submitAdmin(path:string,payload:Record<string,unknown>,success:string){
    if(!session||!eventId)return;
    setBusy(true);setError('');setNotice('');
    try{await request(`${API}/events/${eventId}/${path}`,session.access_token,'POST',payload);setNotice(success);await loadOverview(eventId,session);}
    catch(e){setError(e instanceof Error?e.message:'Action failed.');}
    setBusy(false);
  }
  async function checkIn(attendeeId:string){
    if(!session||!eventId)return;
    setBusy(true);setError('');setNotice('');
    try{await request(`${API}/events/${eventId}/attendees/${attendeeId}/checkin`,session.access_token,'POST',{});setNotice('Guest checked in.');await loadOverview(eventId,session);}
    catch(e){setError(e instanceof Error?e.message:'Check-in failed.');}
    setBusy(false);
  }
  async function signOut(){await supabaseBrowser?.auth.signOut();setSession(null);setEvents([]);setOverview(null);}

  if(!supabaseBrowser)return <main className="min-h-screen bg-[#f8f5f1] p-6 text-[#29221e]"><h1 className="font-serif text-3xl">Forever Queen Admin</h1><p className="mt-3">Supabase browser authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the preview environment.</p></main>;

  return <main className="min-h-screen bg-[#f8f5f1] px-4 py-8 text-[#29221e] sm:px-8"><div className="mx-auto max-w-6xl">
    <header className="flex items-center justify-between border-b border-[#bba98e]/40 pb-5"><div><p className="text-xs tracking-[.28em] text-[#876a4c]">FOREVER QUEEN · EVENT MANAGEMENT</p><h1 className="mt-2 font-serif text-3xl">Admin Portal</h1></div>{session&&<button onClick={signOut} className="rounded-full border border-[#876a4c]/40 px-4 py-2 text-sm">Sign out</button>}</header>
    {!session?<form onSubmit={signIn} className="mx-auto mt-16 max-w-md rounded-2xl border border-[#bba98e]/40 bg-white p-6 shadow-sm"><h2 className="font-serif text-2xl">Administrator sign in</h2><p className="mt-2 text-sm text-[#71645b]">Only provisioned administrators can access this portal.</p><label className="mt-6 block text-sm">Email<input autoComplete="username" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-2 w-full rounded-lg border border-[#cfc3b5] p-3"/></label><label className="mt-4 block text-sm">Password<input autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className="mt-2 w-full rounded-lg border border-[#cfc3b5] p-3"/></label><button disabled={busy} className="mt-6 w-full rounded-lg bg-[#6f3f47] p-3 text-white disabled:opacity-50">{busy?'Signing in…':'Sign in'}</button></form>:<section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl">Event overview</h2><div className="flex gap-2"><select value={eventId} onChange={async e=>{const id=e.target.value;setEventId(id);if(session)try{await loadOverview(id,session);}catch(err){setError(err instanceof Error?err.message:'Unable to load event.');}}} className="max-w-[220px] rounded-lg border border-[#cfc3b5] bg-white p-3">{events.map(ev=><option key={ev.id} value={ev.id}>{ev.name}</option>)}</select><button onClick={()=>void refresh()} className="rounded-lg border border-[#cfc3b5] px-3 text-sm">Refresh</button></div></div>
      {!events.length?<p className="mt-8 rounded-xl bg-white p-6">No events are assigned to this administrator.</p>:overview&&<>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">{Object.entries(overview.metrics).map(([key,value])=><article key={key} className="rounded-xl border border-[#bba98e]/30 bg-white p-4"><p className="text-xs capitalize text-[#75685d]">{key.replace(/([A-Z])/g,' $1')}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></article>)}</div>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">Create invitation code</h3><form onSubmit={e=>{e.preventDefault();void submitAdmin('eligibility',{guestName:guestName.trim(),invitationCode:invitationCode.trim()||null,maxAllowedGuests:guestLimit,categoryId:invitationCategory||null},'Invitation code created.');setGuestName('');setInvitationCode('');}} className="mt-4 grid gap-3"><input required value={guestName} onChange={e=>setGuestName(e.target.value)} placeholder="Guest full name" className="rounded-lg border border-[#cfc3b5] p-3"/><input value={invitationCode} onChange={e=>setInvitationCode(e.target.value.toUpperCase())} placeholder="Custom code (optional; auto-generated if blank)" className="rounded-lg border border-[#cfc3b5] p-3"/><select value={guestLimit} onChange={e=>setGuestLimit(Number(e.target.value) as 1|2)} className="rounded-lg border border-[#cfc3b5] bg-white p-3"><option value={1}>1 seat</option><option value={2}>Up to 2 seats</option></select><select value={invitationCategory} onChange={e=>setInvitationCategory(e.target.value)} className="rounded-lg border border-[#cfc3b5] bg-white p-3"><option value="">No category assigned</option>{overview.categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select><button disabled={busy} className="rounded-lg bg-[#6f3f47] p-3 text-white">Create invitation</button></form><div className="mt-5 max-h-64 space-y-2 overflow-auto">{overview.eligibilityRecords.map((r,i)=><div key={String(r.id??i)} className="rounded-lg bg-[#f8f5f1] p-3 text-sm"><strong>{String(r.invitation_code??'')}</strong><p>{String(r.guest_name??'')} · {r.is_eligible?'Eligible':'Revoked'} · max {String(r.max_allowed_guests??'')} guest(s)</p></div>)}{!overview.eligibilityRecords.length&&<p className="text-sm text-[#75685d]">No invitation codes yet.</p>}</div></section>
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">Seating setup</h3><p className="mt-1 text-xs text-[#75685d]">Create the real zones and table capacities supplied by the host. No seating plan has been assumed.</p><form onSubmit={e=>{e.preventDefault();void submitAdmin('zones',{name:zoneName.trim(),slug:zoneSlug.trim()},'Seating zone created.');setZoneName('');setZoneSlug('');}} className="mt-4 grid gap-2"><p className="text-sm font-medium">Add zone</p><input required value={zoneName} onChange={e=>setZoneName(e.target.value)} placeholder="Zone name" className="rounded-lg border border-[#cfc3b5] p-3"/><input required value={zoneSlug} onChange={e=>setZoneSlug(e.target.value)} placeholder="Zone slug" className="rounded-lg border border-[#cfc3b5] p-3"/><button disabled={busy} className="rounded-lg border border-[#876a4c]/40 p-3 text-sm">Add zone</button></form><form onSubmit={e=>{e.preventDefault();void submitAdmin('tables',{zoneId:tableZone,tableCode:tableCode.trim(),label:tableLabel.trim(),capacity:Number(tableCapacity)},'Table and seats created.');setTableCode('');setTableLabel('');}} className="mt-5 grid gap-2"><p className="text-sm font-medium">Add table</p><select required value={tableZone} onChange={e=>setTableZone(e.target.value)} className="rounded-lg border border-[#cfc3b5] bg-white p-3"><option value="">Choose zone</option>{overview.zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select><input required value={tableCode} onChange={e=>setTableCode(e.target.value.toUpperCase())} placeholder="Table code (e.g. A1)" className="rounded-lg border border-[#cfc3b5] p-3"/><input required value={tableLabel} onChange={e=>setTableLabel(e.target.value)} placeholder="Table label" className="rounded-lg border border-[#cfc3b5] p-3"/><input required type="number" min="1" max="130" value={tableCapacity} onChange={e=>setTableCapacity(e.target.value)} placeholder="Seats at table" className="rounded-lg border border-[#cfc3b5] p-3"/><button disabled={busy||!overview.zones.length} className="rounded-lg bg-[#6f3f47] p-3 text-white">Create table and seats</button></form><div className="mt-4 space-y-2 text-sm">{overview.tables.map(t=><p key={t.id} className="rounded-lg bg-[#f8f5f1] p-3">{t.label} · {t.capacity} seats</p>)}</div></section>
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">Guest categories</h3><form onSubmit={e=>{e.preventDefault();void submitAdmin('categories',{code:categoryCode.trim().toLowerCase(),label:categoryLabel.trim()},'Category created.');setCategoryCode('');setCategoryLabel('');}} className="mt-4 grid gap-2"><input required value={categoryCode} onChange={e=>setCategoryCode(e.target.value)} placeholder="Category code (family, church, friend…)" className="rounded-lg border border-[#cfc3b5] p-3"/><input required value={categoryLabel} onChange={e=>setCategoryLabel(e.target.value)} placeholder="Display label" className="rounded-lg border border-[#cfc3b5] p-3"/><button disabled={busy} className="rounded-lg bg-[#6f3f47] p-3 text-white">Add category</button></form><div className="mt-4 flex flex-wrap gap-2">{overview.categories.map(c=><span key={c.id} className="rounded-full bg-[#f8f5f1] px-3 py-2 text-sm">{c.label} · {c.code}</span>)}</div></section>
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5"><h3 className="font-serif text-xl">RSVP registrations</h3><div className="mt-4 space-y-3">{overview.rsvps.map((r,i)=><div key={String(r.id??i)} className="border-b border-[#eee5dc] pb-3 text-sm"><p className="font-medium">{String(r.rsvp_reference??'Registration')}</p><p className="text-[#75685d]">{String(r.primary_email??'No email supplied')} · {String(r.party_size??'')} guest(s) · {String(r.status??'')}</p></div>)}{!overview.rsvps.length&&<p className="text-sm text-[#75685d]">No registrations yet.</p>}</div></section>
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5 lg:col-span-2"><h3 className="font-serif text-xl">Guest check-in</h3><div className="mt-4 grid gap-3 sm:grid-cols-2">{overview.attendees.map((a,i)=><div key={String(a.id??i)} className="flex items-center justify-between gap-3 rounded-lg bg-[#f8f5f1] p-3 text-sm"><div><p className="font-medium">{String(a.full_name??'Guest')}</p><p className="text-[#75685d]">{a.checked_in?'Checked in':'Not checked in'}</p></div><button disabled={busy||Boolean(a.checked_in)} onClick={()=>void checkIn(String(a.id))} className="rounded-lg bg-[#6f3f47] px-3 py-2 text-xs text-white disabled:opacity-40">Check in</button></div>)}{!overview.attendees.length&&<p className="text-sm text-[#75685d]">No registered attendees yet.</p>}</div></section>
          <section className="rounded-xl border border-[#bba98e]/30 bg-white p-5 lg:col-span-2"><h3 className="font-serif text-xl">Vouchers</h3><div className="mt-4 grid gap-3 sm:grid-cols-2">{overview.vouchers.map((v,i)=><div key={String(v.id??i)} className="rounded-lg bg-[#f8f5f1] p-3 text-sm"><p className="font-semibold">{String(v.voucher_code??'Voucher')}</p><p className="text-[#75685d]">{String(v.status??'')} · {String(v.rsvp_reference??'')}</p></div>)}{!overview.vouchers.length&&<p className="text-sm text-[#75685d]">No vouchers issued yet.</p>}</div></section>
        </div>
      </>}
    </section>}
    {notice&&<p className="mt-5 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {error&&<p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  </div></main>;
}
