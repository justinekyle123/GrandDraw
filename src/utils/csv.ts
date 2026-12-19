import type {Participant, WinnerRecord} from '../types/raffle';

export interface ParsedEntry {
  name: string;
  detail?: string;
  groupName?: string;
}

export interface CsvParseResult {
  entries: ParsedEntry[];
  detectedColumns: string[];
  hadHeader: boolean;
  skippedRows: number;
}

const NAME_HEADERS = new Set([
  'name',
  'full name',
  'fullname',
  'participant',
  'participant name',
  'attendee',
  'attendee name',
  'winner',
  'player',
  'member',
  'guest',
  'person',
]);

const FIRST_NAME_HEADERS = new Set(['first name', 'firstname', 'first', 'given name']);
const LAST_NAME_HEADERS = new Set(['last name', 'lastname', 'last', 'surname', 'family name']);

const GROUP_HEADERS = new Set([
  'group',
  'group name',
  'category',
  'tier',
  'segment',
  'type',
  'attendance',
  'guest type',
]);

const DETAIL_HEADERS = new Set([
  'email',
  'e-mail',
  'email address',
  'ticket',
  'ticket id',
  'ticket number',
  'company',
  'organization',
  'org',
  'team',
  'department',
  'role',
  'handle',
  'phone',
  'note',
  'notes',
]);

function detectDelimiter(sampleLines: string[]): string {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestScore = -1;

  for (const delimiter of candidates) {
    const counts = sampleLines
      .slice(0, 5)
      .map((line) => splitDelimitedLine(line, delimiter).length);
    const maxCols = Math.max(...counts, 1);
    const consistent = counts.every((c) => c === counts[0]) && counts[0] > 1;
    const score = maxCols + (consistent ? 10 : 0);
    if (maxCols > 1 && score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }

  return best;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseRows(rawText: string, delimiter: string): string[][] {
  const clean = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    const next = clean[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') {
        i++;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

export function parseParticipantsText(rawText: string): CsvParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {entries: [], detectedColumns: [], hadHeader: false, skippedRows: 0};
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const delimiter = detectDelimiter(lines);
  const rows = parseRows(trimmed, delimiter);

  if (rows.length === 0) {
    return {entries: [], detectedColumns: [], hadHeader: false, skippedRows: 0};
  }

  const firstRowNormalized = rows[0].map((c) => c.toLowerCase().replace(/[_-]+/g, ' ').trim());

  let nameCol = firstRowNormalized.findIndex((c) => NAME_HEADERS.has(c));
  const firstCol = firstRowNormalized.findIndex((c) => FIRST_NAME_HEADERS.has(c));
  const lastCol = firstRowNormalized.findIndex((c) => LAST_NAME_HEADERS.has(c));
  const groupCol = firstRowNormalized.findIndex((c) => GROUP_HEADERS.has(c));
  let detailCol = firstRowNormalized.findIndex((c) => DETAIL_HEADERS.has(c));

  const looksLikeHeader =
    nameCol !== -1 ||
    firstCol !== -1 ||
    lastCol !== -1 ||
    groupCol !== -1 ||
    detailCol !== -1 ||
    firstRowNormalized.some((c) => c === 'id' || c === 'status');

  const dataRows = looksLikeHeader ? rows.slice(1) : rows;
  const detectedColumns = looksLikeHeader
    ? rows[0]
    : rows[0].map((_, idx) => (idx === 0 ? 'Name' : `Column ${idx + 1}`));

  if (nameCol === -1 && firstCol === -1) {
    nameCol = 0;
  }
  if (detailCol === -1 && rows[0].length > 1) {
    detailCol = firstCol !== -1 && lastCol !== -1 ? (rows[0].length > 2 ? 2 : -1) : 1;
    if (
      detailCol === nameCol ||
      detailCol === firstCol ||
      detailCol === lastCol ||
      detailCol === groupCol
    ) {
      detailCol = -1;
    }
  }

  const entries: ParsedEntry[] = [];
  let skippedRows = 0;

  for (const row of dataRows) {
    let fullName = '';
    if (firstCol !== -1) {
      const first = row[firstCol] ?? '';
      const last = lastCol !== -1 ? (row[lastCol] ?? '') : '';
      fullName = `${first} ${last}`.trim();
    } else if (nameCol !== -1) {
      fullName = (row[nameCol] ?? '').trim();
    }

    if (!fullName) {
      skippedRows++;
      continue;
    }

    const detail =
      detailCol !== -1 && row[detailCol] && row[detailCol].trim() !== fullName
        ? row[detailCol].trim()
        : undefined;

    const groupName =
      groupCol !== -1 && row[groupCol] ? row[groupCol].trim() || undefined : undefined;

    entries.push({name: fullName, detail, groupName});
  }

  return {
    entries,
    detectedColumns,
    hadHeader: looksLikeHeader,
    skippedRows,
  };
}

export function createTicketNumber(index: number): string {
  return `T-${String(index).padStart(4, '0')}`;
}

export function buildParticipantsFromEntries(
  entries: ParsedEntry[],
  source: 'manual' | 'csv',
  existingCount: number,
  defaultGroupId: string,
  resolveGroupId?: (groupName: string) => string,
): Participant[] {
  const baseTime = Date.now();
  return entries.map((entry, idx) => ({
    id: `${baseTime}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
    name: entry.name,
    detail: entry.detail,
    groupId:
      entry.groupName && resolveGroupId ? resolveGroupId(entry.groupName) : defaultGroupId,
    ticketNumber: createTicketNumber(existingCount + idx + 1),
    source,
    addedAt: baseTime + idx,
  }));
}

export function pickCryptoRandomIndex(length: number): number {
  if (length <= 1) return 0;
  const maxValid = Math.floor(0xffffffff / length) * length;
  const array = new Uint32Array(1);
  let value = 0;
  do {
    crypto.getRandomValues(array);
    value = array[0];
  } while (value >= maxValid);
  return value % length;
}

export const SAMPLE_CSV_CONTENT = `Name,Email,Group
Maya Lin,maya.lin@northstar.io,Members
Jordan Alvarez,j.alvarez@civicstudio.org,Members
Priya Patel,priya@harborline.co,Members
Lucas Moreau,lucas.moreau@atelier.fr,Invites/Visitor
Hannah Brooks,hannah.b@fieldwork.dev,Members
Devon Kim,devon.kim@meridian.ai,Invites/Visitor
Sofia Rossi,sofia.rossi@verbena.it,Members
Marcus Vance,mvance@summitworks.com,Invites/Visitor
Elena Novak,elena@polaris-events.com,Members
Tariq Hassan,tariq@crescentcloud.net,Invites/Visitor
Claire Bennett,claire.b@oakridge.org,Members
Noah Lindqvist,noah@nordiccraft.se,Invites/Visitor`;

export function downloadCsvFile(filename: string, content: string): void {
  const blob = new Blob([content], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportWinnersCsv(winners: WinnerRecord[]): void {
  const escape = (val: string) => {
    if (/[",\n\r]/.test(val)) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };

  const header = ['Draw Order', 'Ticket', 'Winner Name', 'Group', 'Detail', 'Prize', 'Drawn At'];
  const rows = winners.map((w, idx) => [
    String(winners.length - idx),
    w.ticketNumber,
    w.name,
    w.groupName,
    w.detail ?? '',
    w.prize,
    new Date(w.drawnAt).toISOString(),
  ]);

  const csv = [header, ...rows].map((row) => row.map(escape).join(',')).join('\n');
  downloadCsvFile(`granddraw-winners-${new Date().toISOString().slice(0, 10)}.csv`, csv);
}
