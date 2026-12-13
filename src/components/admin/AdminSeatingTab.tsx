import { useMemo, useState, type FormEvent } from 'react';
import { Lock, Plus, Unlock } from 'lucide-react';
import {
  ApiRequestError,
  setCategoryRuleApi,
  toggleSeatBlockApi,
  upsertRelationshipCategoryApi,
  upsertSeatingTableApi,
  upsertSeatingZoneApi,
  type AdminEventOverview,
  type AdminSeatRow,
} from '../../services/rsvpApi';

interface AdminSeatingTabProps {
  token: string;
  overview: AdminEventOverview;
  onRefresh: () => Promise<void>;
  onAuthExpired: () => void;
}

function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toSnakeCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function AdminSeatingTab({
  token,
  overview,
  onRefresh,
  onAuthExpired,
}: AdminSeatingTabProps) {
  // Zone creation form
  const [zoneName, setZoneName] = useState('');
  const [zoneSlug, setZoneSlug] = useState('');
  const [zoneDesc, setZoneDesc] = useState('');
  const [zoneSaving, setZoneSaving] = useState(false);

  // Table creation form
  const [tableZoneId, setTableZoneId] = useState('');
  const [tableCode, setTableCode] = useState('');
  const [tableLabel, setTableLabel] = useState('');
  const [tableCapacity, setTableCapacity] = useState(10);
  const [tableSaving, setTableSaving] = useState(false);

  // Category & Rule forms
  const [catLabel, setCatLabel] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  const [ruleType, setRuleType] = useState<'zone' | 'table'>('zone');
  const [ruleCategoryId, setRuleCategoryId] = useState('');
  const [ruleTargetId, setRuleTargetId] = useState('');
  const [rulePriority, setRulePriority] = useState(1);
  const [ruleSaving, setRuleSaving] = useState(false);

  const [busySeatId, setBusySeatId] = useState<string | null>(null);
  const [busyTableId, setBusyTableId] = useState<string | null>(null);
  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const zoneById = useMemo(
    () => new Map(overview.zones.map((z) => [z.id, z])),
    [overview.zones]
  );
  const tableById = useMemo(
    () => new Map(overview.tables.map((t) => [t.id, t])),
    [overview.tables]
  );
  const categoryById = useMemo(
    () => new Map(overview.categories.map((c) => [c.id, c])),
    [overview.categories]
  );
  const attendeeById = useMemo(
    () => new Map(overview.attendees.map((a) => [a.id, a])),
    [overview.attendees]
  );

  const seatsByTableId = useMemo(() => {
    const map = new Map<string, AdminSeatRow[]>();
    for (const s of overview.seats) {
      const list = map.get(s.table_id) ?? [];
      list.push(s);
      map.set(s.table_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.seat_number - b.seat_number);
    }
    return map;
  }, [overview.seats]);

  const handleApiError = (err: unknown, fallback: string) => {
    if (err instanceof ApiRequestError && err.status === 401) {
      onAuthExpired();
      return;
    }
    setError(err instanceof ApiRequestError ? err.message : fallback);
  };

  const handleCreateZone = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = zoneName.trim();
    const cleanSlug = toSlug(zoneSlug || cleanName);
    if (!cleanName || !cleanSlug) {
      setError('Zone name and slug are required.');
      return;
    }
    setZoneSaving(true);
    try {
      await upsertSeatingZoneApi(token, overview.event.id, {
        name: cleanName,
        slug: cleanSlug,
        description: zoneDesc.trim(),
        sortOrder: overview.zones.length + 1,
        isActive: true,
      });
      setZoneName('');
      setZoneSlug('');
      setZoneDesc('');
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to create seating zone.');
    } finally {
      setZoneSaving(false);
    }
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const selectedZoneId = tableZoneId || overview.zones[0]?.id || '';
    const cleanCode = tableCode.trim().toUpperCase();
    const cleanLabel = tableLabel.trim();

    if (!selectedZoneId) {
      setError('Create or select a seating zone first.');
      return;
    }
    if (!cleanCode || !cleanLabel || tableCapacity <= 0) {
      setError('Valid zone, alphanumeric table code, label, and capacity are required.');
      return;
    }

    setTableSaving(true);
    try {
      await upsertSeatingTableApi(token, overview.event.id, {
        zoneId: selectedZoneId,
        tableCode: cleanCode,
        label: cleanLabel,
        capacity: Number(tableCapacity),
        sortOrder: overview.tables.length + 1,
        isActive: true,
      });
      setTableCode('');
      setTableLabel('');
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to create seating table.');
    } finally {
      setTableSaving(false);
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanLabel = catLabel.trim();
    const cleanCode = toSnakeCode(catCode || cleanLabel);
    if (!cleanLabel || !cleanCode) {
      setError('Category label and code are required.');
      return;
    }
    setCatSaving(true);
    try {
      await upsertRelationshipCategoryApi(token, overview.event.id, {
        code: cleanCode,
        label: cleanLabel,
        sortOrder: overview.categories.length + 1,
        isActive: true,
      });
      setCatLabel('');
      setCatCode('');
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to save guest category.');
    } finally {
      setCatSaving(false);
    }
  };

  const handleCreateRule = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ruleCategoryId || !ruleTargetId) {
      setError('Select both a category and a target zone/table.');
      return;
    }
    setRuleSaving(true);
    try {
      await setCategoryRuleApi(token, overview.event.id, {
        ruleType,
        categoryId: ruleCategoryId,
        zoneId: ruleType === 'zone' ? ruleTargetId : undefined,
        tableId: ruleType === 'table' ? ruleTargetId : undefined,
        priority: Number(rulePriority),
        enabled: true,
      });
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to assign category seating rule.');
    } finally {
      setRuleSaving(false);
    }
  };

  const handleToggleZoneActive = async (zone: (typeof overview.zones)[number]) => {
    setBusyZoneId(zone.id);
    setError(null);
    try {
      await upsertSeatingZoneApi(token, overview.event.id, {
        zoneId: zone.id,
        isActive: !zone.is_active,
      });
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to update zone status.');
    } finally {
      setBusyZoneId(null);
    }
  };

  const handleToggleTableActive = async (
    table: (typeof overview.tables)[number]
  ) => {
    setBusyTableId(table.id);
    setError(null);
    try {
      await upsertSeatingTableApi(token, overview.event.id, {
        tableId: table.id,
        isActive: !table.is_active,
      });
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to update table status.');
    } finally {
      setBusyTableId(null);
    }
  };

  const handleToggleSeatBlock = async (seat: AdminSeatRow) => {
    setBusySeatId(seat.id);
    setError(null);
    try {
      await toggleSeatBlockApi(
        token,
        overview.event.id,
        seat.id,
        seat.status === 'available'
      );
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to update seat status.');
    } finally {
      setBusySeatId(null);
    }
  };

  const handleRemoveRule = async (
    type: 'zone' | 'table',
    categoryId: string,
    targetId: string
  ) => {
    setError(null);
    try {
      await setCategoryRuleApi(token, overview.event.id, {
        ruleType: type,
        categoryId,
        zoneId: type === 'zone' ? targetId : undefined,
        tableId: type === 'table' ? targetId : undefined,
        enabled: false,
      });
      await onRefresh();
    } catch (err) {
      handleApiError(err, 'Failed to remove rule.');
    }
  };

  const zoneRules = overview.categoryZoneRules ?? [];
  const tableRules = overview.categoryTableRules ?? [];

  return (
    <div className="space-y-6">
      {/* Capacity Allocation Progress */}
      <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-baseline">
          <h2 className="font-serif text-xl font-medium text-[#1F1B1A]">
            Event Seating Capacity
          </h2>
          <p className="text-xs tracking-[0.14em] uppercase text-[#5C4E4A] tabular-nums">
            Configured Active:{' '}
            <strong className="font-semibold text-[#1F1B1A]">
              {overview.metrics.configuredActiveTableCapacity}
            </strong>{' '}
            / {overview.metrics.totalCapacity} · Unallocated:{' '}
            <strong className="font-semibold text-[#6F3F47]">
              {overview.metrics.unconfiguredCapacity}
            </strong>
          </p>
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#FCF9F8] border border-[#7B5849]/15">
          <div
            className="h-full rounded-full bg-[#6F3F47] transition-all"
            style={{
              width: `${Math.min(
                100,
                Math.round(
                  (overview.metrics.configuredActiveTableCapacity /
                    Math.max(1, overview.metrics.totalCapacity)) *
                    100
                )
              )}%`,
            }}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-[#6F3F47]/40 bg-white p-4 text-sm text-[#6F3F47]"
        >
          {error}
        </div>
      )}

      {/* Creation Grid: Zones & Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Create Seating Zone */}
        <form
          onSubmit={handleCreateZone}
          className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
        >
          <div className="flex items-center gap-2 border-b border-[#7B5849]/15 pb-3">
            <Plus className="h-4 w-4 text-[#6F3F47]" aria-hidden="true" />
            <h3 className="font-serif text-lg font-medium text-[#1F1B1A]">
              Add Seating Zone
            </h3>
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="zone-name"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Zone Name *
              </label>
              <input
                id="zone-name"
                type="text"
                required
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                placeholder="Host-defined zone name"
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="zone-slug"
                  className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
                >
                  Slug (Auto if blank)
                </label>
                <input
                  id="zone-slug"
                  type="text"
                  value={zoneSlug}
                  onChange={(e) => setZoneSlug(e.target.value)}
                  placeholder="lowercase-slug"
                  className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="zone-desc"
                  className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
                >
                  Notes (Optional)
                </label>
                <input
                  id="zone-desc"
                  type="text"
                  value={zoneDesc}
                  onChange={(e) => setZoneDesc(e.target.value)}
                  placeholder="Optional zone notes"
                  className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={zoneSaving}
              className="min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2 text-xs font-medium tracking-[0.16em] uppercase text-white hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
            >
              {zoneSaving ? 'Saving Zone…' : 'Create Zone'}
            </button>
          </div>
        </form>

        {/* Create Seating Table */}
        <form
          onSubmit={handleCreateTable}
          className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
        >
          <div className="flex items-center gap-2 border-b border-[#7B5849]/15 pb-3">
            <Plus className="h-4 w-4 text-[#6F3F47]" aria-hidden="true" />
            <h3 className="font-serif text-lg font-medium text-[#1F1B1A]">
              Add Table &amp; Generate Seats
            </h3>
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="table-zone"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Seating Zone *
              </label>
              <select
                id="table-zone"
                value={tableZoneId || overview.zones[0]?.id || ''}
                onChange={(e) => setTableZoneId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                {overview.zones.length === 0 ? (
                  <option value="">Create a seating zone first</option>
                ) : (
                  overview.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} {!z.is_active ? '(Inactive)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="table-code"
                  className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
                >
                  Code *
                </label>
                <input
                  id="table-code"
                  type="text"
                  required
                  value={tableCode}
                  onChange={(e) => setTableCode(e.target.value.toUpperCase())}
                  placeholder="T1"
                  className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm uppercase text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="table-label"
                  className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
                >
                  Label *
                </label>
                <input
                  id="table-label"
                  type="text"
                  required
                  value={tableLabel}
                  onChange={(e) => setTableLabel(e.target.value)}
                  placeholder="Table 1"
                  className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="table-cap"
                  className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
                >
                  Seats *
                </label>
                <input
                  id="table-cap"
                  type="number"
                  min={1}
                  max={overview.event.total_capacity}
                  required
                  value={tableCapacity}
                  onChange={(e) => setTableCapacity(Number(e.target.value))}
                  className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={tableSaving || overview.zones.length === 0}
              className="min-h-[44px] rounded-full bg-[#6F3F47] px-6 py-2 text-xs font-medium tracking-[0.16em] uppercase text-white hover:bg-[#5B3239] disabled:opacity-50 cursor-pointer"
            >
              {tableSaving ? 'Creating Table…' : 'Create Table & Sync Seats'}
            </button>
          </div>
        </form>
      </div>

      {/* Categories & Placement Rules */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateCategory}
          className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
        >
          <h3 className="font-serif text-lg font-medium text-[#1F1B1A]">
            Guest Relationship Categories
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cat-label"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Category Label *
              </label>
              <input
                id="cat-label"
                type="text"
                required
                value={catLabel}
                onChange={(e) => setCatLabel(e.target.value)}
                placeholder="e.g. Immediate Family"
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="cat-code"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Code (Auto if blank)
              </label>
              <input
                id="cat-code"
                type="text"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                placeholder="immediate_family"
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 font-mono text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={catSaving}
            className="mt-3 min-h-[44px] rounded-full border border-[#6F3F47] px-5 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] hover:bg-[#6F3F47] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            {catSaving ? 'Saving…' : 'Save Category'}
          </button>

          {overview.categories.length > 0 && (
            <div className="mt-4 divide-y divide-[#7B5849]/10 border-t border-[#7B5849]/15 text-xs">
              {overview.categories.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between py-2"
                >
                  <span className="font-medium text-[#1F1B1A]">{c.label}</span>
                  <span className="font-mono text-[#7B5849]">{c.code}</span>
                </div>
              ))}
            </div>
          )}
        </form>

        <form
          onSubmit={handleCreateRule}
          className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6"
        >
          <h3 className="font-serif text-lg font-medium text-[#1F1B1A]">
            Category Placement Priority Rules
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="rule-cat"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Category
              </label>
              <select
                id="rule-cat"
                value={ruleCategoryId}
                onChange={(e) => setRuleCategoryId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                <option value="">Select category</option>
                {overview.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-type"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Rule Target Type
              </label>
              <select
                id="rule-type"
                value={ruleType}
                onChange={(e) => {
                  setRuleType(e.target.value as 'zone' | 'table');
                  setRuleTargetId('');
                }}
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                <option value="zone">Preferred Zone</option>
                <option value="table">Preferred Table</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-target"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                {ruleType === 'zone' ? 'Zone' : 'Table'}
              </label>
              <select
                id="rule-target"
                value={ruleTargetId}
                onChange={(e) => setRuleTargetId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              >
                <option value="">Select {ruleType}</option>
                {ruleType === 'zone'
                  ? overview.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))
                  : overview.tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.table_code})
                      </option>
                    ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rule-priority"
                className="block text-[11px] font-medium tracking-[0.14em] uppercase text-[#5C4E4A]"
              >
                Priority (1 = Highest)
              </label>
              <input
                id="rule-priority"
                type="number"
                min={1}
                value={rulePriority}
                onChange={(e) => setRulePriority(Number(e.target.value))}
                className="mt-1 w-full min-h-[44px] rounded-2xl border border-[#7B5849]/30 bg-[#FCF9F8] px-3.5 text-sm tabular-nums text-[#1F1B1A] focus:border-[#6F3F47] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={ruleSaving}
            className="mt-3 min-h-[44px] rounded-full border border-[#6F3F47] px-5 py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#6F3F47] hover:bg-[#6F3F47] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            {ruleSaving ? 'Saving Rule…' : 'Set Priority Rule'}
          </button>

          {(zoneRules.length > 0 || tableRules.length > 0) && (
            <div className="mt-4 divide-y divide-[#7B5849]/10 border-t border-[#7B5849]/15 text-xs">
              {tableRules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span>
                    {categoryById.get(r.category_id)?.label ?? 'Category'} →{' '}
                    Table {tableById.get(r.table_id)?.label ?? r.table_id}{' '}
                    (Priority {r.priority})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRemoveRule('table', r.category_id, r.table_id)
                    }
                    className="text-[#6F3F47] underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
              {zoneRules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span>
                    {categoryById.get(r.category_id)?.label ?? 'Category'} →{' '}
                    Zone {zoneById.get(r.zone_id)?.name ?? r.zone_id} (Priority{' '}
                    {r.priority})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleRemoveRule('zone', r.category_id, r.zone_id)
                    }
                    className="text-[#6F3F47] underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* Zones, Tables & Seat Inventory Map */}
      <div className="rounded-3xl border border-[#7B5849]/20 bg-white p-5 sm:p-6">
        <h3 className="font-serif text-xl font-medium text-[#1F1B1A]">
          Seating Inventory &amp; Manual Seat Controls
        </h3>
        <p className="mt-1 text-xs text-[#5C4E4A]">
          Click any unreserved seat to block or unblock it manually. Reserved
          seats show the assigned guest and can be moved from the Guests &amp;
          Check-In tab.
        </p>

        {overview.zones.length === 0 && overview.tables.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#5C4E4A]">
            No seating zones or tables configured yet. Use the forms above to
            define zones and tables up to your {overview.event.total_capacity}-seat
            capacity.
          </p>
        ) : (
          <div className="mt-5 space-y-6">
            {overview.zones.map((zone) => {
              const zoneTables = overview.tables.filter(
                (t) => t.zone_id === zone.id
              );
              return (
                <section
                  key={zone.id}
                  className="rounded-2xl border border-[#7B5849]/20 bg-[#FCF9F8] p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#7B5849]/15 pb-3">
                    <div>
                      <h4 className="font-serif text-lg font-medium text-[#1F1B1A]">
                        {zone.name}{' '}
                        <span className="text-xs font-sans tracking-[0.14em] uppercase text-[#7B5849]">
                          · {zone.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </h4>
                      {zone.description && (
                        <p className="text-xs text-[#5C4E4A]">
                          {zone.description}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={busyZoneId === zone.id}
                      onClick={() => void handleToggleZoneActive(zone)}
                      className="min-h-[38px] rounded-full border border-[#7B5849]/35 bg-white px-4 py-1.5 text-xs font-medium tracking-[0.12em] uppercase text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer"
                    >
                      {zone.is_active ? 'Deactivate Zone' : 'Activate Zone'}
                    </button>
                  </div>

                  {zoneTables.length === 0 ? (
                    <p className="mt-3 text-xs italic text-[#5C4E4A]">
                      No tables assigned to this zone yet.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-4">
                      {zoneTables.map((table) => {
                        const tableSeats = seatsByTableId.get(table.id) ?? [];
                        return (
                          <div
                            key={table.id}
                            className="rounded-2xl border border-[#7B5849]/15 bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                              <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#1F1B1A] tabular-nums">
                                {table.label} ({table.table_code}) · Capacity{' '}
                                {table.capacity} ·{' '}
                                {table.is_active ? 'Active' : 'Inactive'}
                              </p>
                              <button
                                type="button"
                                disabled={busyTableId === table.id}
                                onClick={() =>
                                  void handleToggleTableActive(table)
                                }
                                className="min-h-[36px] rounded-full border border-[#7B5849]/30 px-3.5 py-1 text-[11px] font-medium tracking-[0.12em] uppercase text-[#5C4E4A] hover:border-[#6F3F47] hover:text-[#6F3F47] cursor-pointer"
                              >
                                {table.is_active
                                  ? 'Deactivate Table'
                                  : 'Activate Table'}
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              {tableSeats.map((seat) => {
                                const attendee = seat.attendee_id
                                  ? attendeeById.get(seat.attendee_id)
                                  : undefined;
                                const isReserved = seat.status === 'reserved';
                                const isBlocked = seat.status === 'blocked';
                                const tableInactiveBlocked =
                                  seat.block_reason === 'table_inactive';

                                return (
                                  <button
                                    key={seat.id}
                                    type="button"
                                    disabled={
                                      isReserved ||
                                      tableInactiveBlocked ||
                                      busySeatId === seat.id
                                    }
                                    onClick={() =>
                                      void handleToggleSeatBlock(seat)
                                    }
                                    title={
                                      isReserved
                                        ? `Reserved: ${attendee?.full_name ?? 'Guest'}`
                                        : tableInactiveBlocked
                                          ? 'Blocked because table is inactive'
                                          : isBlocked
                                            ? 'Click to unblock seat'
                                            : 'Click to block seat'
                                    }
                                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                                      isReserved
                                        ? 'border-[#6F3F47] bg-[#6F3F47] text-white cursor-default'
                                        : isBlocked
                                          ? 'border-[#7B5849]/30 bg-[#EAE2DE] text-[#5C4E4A] hover:border-[#6F3F47]'
                                          : 'border-[#7B5849]/30 bg-[#FCF9F8] text-[#1F1B1A] hover:border-[#6F3F47] cursor-pointer'
                                    }`}
                                  >
                                    {isBlocked && (
                                      <Lock
                                        className="h-3 w-3 shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {seat.status === 'available' && (
                                      <Unlock
                                        className="h-3 w-3 shrink-0 text-[#7B5849]"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span>{seat.seat_label}</span>
                                    {attendee && (
                                      <span className="font-sans text-[11px] opacity-90">
                                        ·{' '}
                                        {attendee.full_name?.trim()
                                          ? attendee.full_name.trim().split(' ')[0]
                                          : 'Guest'}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
