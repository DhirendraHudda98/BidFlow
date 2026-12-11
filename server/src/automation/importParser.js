const MAX_CELL_CHARS = 20_000;

const FIELD_ALIASES = {
  externalId: ['externalid', 'external_id', 'sku', 'item_id', 'id'],
  title: ['title', 'name', 'item_title', 'listing_title'],
  description: ['description', 'desc', 'details', 'body'],
  category: ['category', 'cat', 'category_name'],
  condition: ['condition', 'cond', 'item_condition'],
  startPrice: ['startprice', 'start_price', 'price', 'opening_bid', 'starting_price'],
  reservePrice: ['reserveprice', 'reserve_price', 'reserve'],
  minIncrement: ['minincrement', 'min_increment', 'increment', 'bid_increment'],
  durationHours: ['durationhours', 'duration_hours', 'duration'],
  images: ['images', 'image', 'image_urls', 'image_url', 'photos'],
  tags: ['tags', 'keywords'],
};

function escapeCsvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function detectDelimiter(headerLine) {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = 0;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < headerLine.length; i += 1) {
      const ch = headerLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseCsvRecords(text, { maxRows = 600 } = {}) {
  let clean = String(text || '');
  if (clean.charCodeAt(0) === 0xfeff) {
    clean = clean.slice(1);
  }
  clean = clean.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const firstNewline = clean.indexOf('\n');
  const firstLine = firstNewline === -1 ? clean : clean.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          if (field.length < MAX_CELL_CHARS) field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (field.length < MAX_CELL_CHARS) {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) {
        records.push(row);
        if (records.length > maxRows + 1) {
          const err = new Error(`CSV exceeds maximum row limit (${maxRows})`);
          err.code = 'ROW_LIMIT_EXCEEDED';
          throw err;
        }
      }
      row = [];
    } else if (field.length < MAX_CELL_CHARS) {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) {
      records.push(row);
    }
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h) => h.trim());
  const seen = new Set();
  for (const h of headers) {
    const lower = h.toLowerCase();
    if (!lower) continue;
    if (seen.has(lower)) {
      const err = new Error(`Duplicate CSV header: "${h}"`);
      err.code = 'DUPLICATE_HEADER';
      throw err;
    }
    seen.add(lower);
  }

  const rows = [];
  for (let r = 1; r < records.length; r += 1) {
    const cells = records[r];
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (cells[c] ?? '').trim();
    }
    rows.push(obj);
  }

  return { headers, rows };
}

function parseJsonRecords(text, { maxRows = 600 } = {}) {
  const parsed = JSON.parse(String(text || '[]'));
  if (!Array.isArray(parsed)) {
    const err = new Error('JSON import must be an array of listing objects');
    err.code = 'INVALID_JSON_FORMAT';
    throw err;
  }
  if (parsed.length > maxRows) {
    const err = new Error(`JSON exceeds maximum row limit (${maxRows})`);
    err.code = 'ROW_LIMIT_EXCEEDED';
    throw err;
  }
  const headerSet = new Set();
  for (const item of parsed) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      Object.keys(item).forEach((k) => headerSet.add(k));
    }
  }
  return { headers: Array.from(headerSet), rows: parsed };
}

function detectColumnMapping(headers = []) {
  const mapping = {};
  const confidence = {};

  for (const header of headers) {
    const clean = String(header || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    let matched = null;
    for (const [targetField, aliases] of Object.entries(FIELD_ALIASES)) {
      if (aliases.includes(clean)) {
        matched = targetField;
        confidence[header] = clean === targetField.toLowerCase() ? 1 : 0.85;
        break;
      }
    }
    if (matched) {
      mapping[header] = matched;
    } else if (clean.startsWith('attr_') || clean.startsWith('attribute_')) {
      const attrKey = clean.replace(/^(attr_|attribute_)/, '');
      mapping[header] = `attributes.${attrKey}`;
      confidence[header] = 0.8;
    }
  }

  return { mapping, confidence };
}

function applyColumnMapping(rawRow, mapping = {}) {
  const out = {};
  const attributes = {};

  for (const [col, val] of Object.entries(rawRow || {})) {
    const target = mapping[col] || col;
    if (target.startsWith('attributes.')) {
      const attrKey = target.slice('attributes.'.length);
      if (val !== undefined && val !== null && val !== '') {
        attributes[attrKey] = val;
      }
    } else {
      out[target] = val;
    }
  }

  if (typeof out.images === 'string') {
    out.images = out.images
      .split(/[|,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof out.tags === 'string') {
    out.tags = out.tags
      .split(/[|,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Object.keys(attributes).length > 0) {
    out.attributes = { ...(out.attributes || {}), ...attributes };
  }

  return out;
}

module.exports = {
  escapeCsvCell,
  parseCsvRecords,
  parseJsonRecords,
  detectColumnMapping,
  applyColumnMapping,
};
