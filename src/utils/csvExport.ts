import type {
  AdminAttendeeRow,
  AdminRelationshipCategory,
  AdminRsvpRow,
} from '../services/rsvpApi';

/**
 * Escapes a single CSV field according to RFC 4180 and prefixes leading
 * spreadsheet formula characters (=, +, -, @, tab, CR) so exported files
 * cannot trigger formula injection in Excel or Google Sheets.
 */
export function escapeCsvCell(rawValue: unknown): string {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface GuestExportParams {
  eventSlug: string;
  rsvps: AdminRsvpRow[];
  attendeesByRsvpId: Map<string, AdminAttendeeRow[]>;
  categoryById: Map<string, AdminRelationshipCategory>;
}

export function buildGuestRegisterCsv({
  rsvps,
  attendeesByRsvpId,
  categoryById,
}: Omit<GuestExportParams, 'eventSlug'>): string {
  const headers = [
    'Guest Name',
    'Contact Email',
    'Contact Phone',
    'Relationship',
    'Attendance Type',
    'Number of Attendees',
    'Companion Name',
    'Registration Date',
    'RSVP Status',
    'Check-In Status',
    'Confirmation Reference',
  ];

  const rows = rsvps.map((rsvp) => {
    const attList = attendeesByRsvpId.get(rsvp.id) ?? [];
    const primary = attList.find((a) => a.is_primary) ?? attList[0] ?? null;
    const companion = attList.find((a) => !a.is_primary) ?? null;
    const category = rsvp.category_id
      ? categoryById.get(rsvp.category_id)?.label ?? ''
      : '';

    const checkedInCount = attList.filter((a) => a.checked_in).length;
    const totalCount = attList.length || rsvp.party_size;
    let checkInStatus = 'Awaiting Check-In';
    if (rsvp.status === 'cancelled') {
      checkInStatus = 'Cancelled';
    } else if (checkedInCount >= totalCount && totalCount > 0) {
      checkInStatus = 'Checked In';
    } else if (checkedInCount > 0) {
      checkInStatus = `Partially Checked In (${checkedInCount}/${totalCount})`;
    }

    const registrationDate = rsvp.created_at
      ? new Date(rsvp.created_at).toISOString()
      : '';

    return [
      primary?.full_name?.trim() || '',
      rsvp.primary_email,
      rsvp.primary_phone?.trim() || '',
      category,
      rsvp.party_size === 2 ? 'With Companion' : 'Attending Alone',
      rsvp.party_size,
      rsvp.party_size === 2 ? companion?.full_name?.trim() || '' : '',
      registrationDate,
      rsvp.status === 'confirmed' ? 'Confirmed' : 'Cancelled',
      checkInStatus,
      rsvp.rsvp_reference,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function triggerCsvDownload(csvContent: string, eventSlug: string): void {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeSlug = eventSlug.replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
  const filename = `${safeSlug}-guest-register-${dateStamp}.csv`;

  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
