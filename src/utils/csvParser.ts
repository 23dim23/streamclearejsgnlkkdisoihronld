import { ChannelSubscription } from '../types/app';

const CHANNEL_ACCENTS = ['#3B82F6', '#06B6D4', '#8B5CF6', '#2563EB', '#0EA5E9'];

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current.trim());
  return cells;
}

export function parseYouTubeSubscriptionsCsv(csvText: string): ChannelSubscription[] {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('Файл CSV пуст.');
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('В CSV не найдено строк с подписками.');
  }

  const headerLine = lines[0];
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const headers = parseCsvLine(headerLine, delimiter).map((h) =>
    h.toLowerCase().replace(/["']/g, '').trim()
  );

  let idIdx = headers.findIndex(
    (h) =>
      h.includes('channel id') ||
      h.includes('id канала') ||
      h.includes('идентификатор канала') ||
      h === 'id'
  );
  let urlIdx = headers.findIndex(
    (h) => h.includes('channel url') || h.includes('url канала') || h.includes('url')
  );
  let titleIdx = headers.findIndex(
    (h) =>
      h.includes('channel title') ||
      h.includes('название канала') ||
      h.includes('title') ||
      h.includes('название')
  );

  // Fallback for standard Google Takeout column order: Channel Id, Channel Url, Channel Title
  if (idIdx === -1 && headers.length >= 3) {
    idIdx = 0;
    urlIdx = 1;
    titleIdx = 2;
  }

  if (titleIdx === -1 && idIdx === -1) {
    throw new Error(
      'Не удалось определить колонки. Ожидается формат Google Takeout (Channel Id, Channel Url, Channel Title).'
    );
  }

  const parsed: ChannelSubscription[] = [];
  const seenIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i], delimiter);
    const rawId = idIdx >= 0 ? cols[idIdx] || '' : '';
    const rawUrl = urlIdx >= 0 ? cols[urlIdx] || '' : '';
    const rawTitle = titleIdx >= 0 ? cols[titleIdx] || '' : '';

    const title = rawTitle.trim() || rawId.trim();
    const channelId =
      rawId.trim() ||
      rawUrl.split('/').filter(Boolean).pop() ||
      `imported_${i}_${title.slice(0, 8)}`;

    if (!title || seenIds.has(channelId)) {
      continue;
    }

    seenIds.add(channelId);
    const url =
      rawUrl.trim() || `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`;

    parsed.push({
      channelId,
      title,
      url,
      accent: CHANNEL_ACCENTS[parsed.length % CHANNEL_ACCENTS.length],
      importedAt: nowIso,
    });
  }

  if (parsed.length === 0) {
    throw new Error('Не найдено валидных каналов для импорта.');
  }

  return parsed;
}
