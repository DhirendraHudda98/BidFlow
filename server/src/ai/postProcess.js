const { z } = require('zod');

const CLAIM_PHRASES = [
  /\b100%\s*authentic\b/gi,
  /\bguaranteed\s+authentic\b/gi,
  /\bauthentic\b/gi,
  /\bgenuine\b/gi,
  /\b100%\s*original\b/gi,
  /\bguaranteed\b/gi,
  /\bcertified\b/gi,
];

const aiOutputSchema = z
  .object({
    draft: z
      .object({
        title: z.string().max(140).nullable(),
        description: z.string().max(2000),
        category: z.string().max(60),
        condition: z.enum(['new', 'like_new', 'good', 'fair', 'for_parts']).default('good'),
        attributes: z.record(z.string(), z.unknown()).default({}),
        tags: z.array(z.string().max(40)).max(15).default([]),
      })
      .strict(),
    confidence: z.record(z.string(), z.number().min(0).max(1)).default({}),
    evidence: z.record(z.string(), z.string().max(240)).default({}),
    flags: z
      .object({
        prohibited: z.boolean().default(false),
        multipleItems: z.boolean().default(false),
        noItem: z.boolean().default(false),
        possibleFace: z.boolean().default(false),
        possibleDocument: z.boolean().default(false),
      })
      .strict()
      .default({}),
    photoTips: z.array(z.string().max(200)).max(6).default([]),
  })
  .strict();

function sanitizeText(input, maxLen = 1500) {
  if (input === null || input === undefined) return '';
  let s = String(input);
  // Strip HTML tags
  s = s.replace(/<[^>]*>/g, '');
  // Convert markdown links [label](url) -> label
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1');
  // Strip bare URLs
  s = s.replace(/https?:\/\/\S+/gi, '');
  // Strip email addresses
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]');
  // Strip phone-like sequences (7+ digits with separators)
  s = s.replace(/(?:\+?\d[\s().-]*){7,}/g, '[redacted-phone] ');
  s = s.replace(/\s+/g, ' ').trim();
  return s.slice(0, maxLen);
}

function stripAuthenticityClaims(text) {
  let out = String(text || '');
  let stripped = false;
  for (const re of CLAIM_PHRASES) {
    if (re.test(out)) {
      stripped = true;
      out = out.replace(re, 'visually consistent with');
    }
  }
  return { text: out.replace(/\s+/g, ' ').trim(), stripped };
}

function postProcessListingResult({ rawOutput, templates = [], hint = '' }) {
  const parsed = aiOutputSchema.parse(rawOutput);

  // Map category to existing template (fallback to Other)
  const matchedTpl =
    templates.find(
      (t) => t.categoryName.toLowerCase() === String(parsed.draft.category || '').toLowerCase()
    ) ||
    templates.find((t) => t.slug === 'other') ||
    templates[0];

  const categoryName = matchedTpl ? matchedTpl.categoryName : 'Other';
  const allowedAttrs = new Map((matchedTpl?.attributes || []).map((a) => [a.key, a]));

  // Normalize attributes strictly against template
  const cleanAttributes = {};
  for (const [k, v] of Object.entries(parsed.draft.attributes || {})) {
    const def = allowedAttrs.get(k);
    if (!def || v === null || v === undefined || v === '') continue;
    if (def.type === 'number') {
      const n = Number(v);
      if (Number.isFinite(n)) cleanAttributes[k] = n;
    } else if (def.type === 'boolean') {
      cleanAttributes[k] = Boolean(v);
    } else if (def.type === 'enum') {
      const matchOpt = (def.options || []).find(
        (opt) => opt.toLowerCase() === String(v).toLowerCase()
      );
      if (matchOpt) cleanAttributes[k] = matchOpt;
    } else {
      cleanAttributes[k] = sanitizeText(v, 100);
    }
  }

  const rawTitle = parsed.draft.title ? sanitizeText(parsed.draft.title, 120) : null;
  const titleClaim = rawTitle ? stripAuthenticityClaims(rawTitle) : { text: null, stripped: false };
  const descClean = sanitizeText(parsed.draft.description, 1500);
  const descClaim = stripAuthenticityClaims(descClean);

  const cleanTags = Array.from(
    new Set(
      (parsed.draft.tags || [])
        .map((t) => sanitizeText(t, 32).toLowerCase())
        .filter(Boolean)
    )
  ).slice(0, 10);

  const conditionScale = matchedTpl?.conditionScale || ['new', 'like_new', 'good', 'fair', 'for_parts'];
  const condition = conditionScale.includes(parsed.draft.condition)
    ? parsed.draft.condition
    : 'good';

  // Keyword & high-risk brand checks (across title, description, tags, attributes, hint)
  const corpus = `${titleClaim.text || ''} ${descClaim.text} ${cleanTags.join(' ')} ${Object.values(
    cleanAttributes
  ).join(' ')} ${hint}`.toLowerCase();

  const prohibitedKeywords = matchedTpl?.prohibitedKeywords || [];
  const highRiskBrands = matchedTpl?.highRiskBrands || [];

  const matchedProhibited = prohibitedKeywords.filter((kw) => corpus.includes(kw.toLowerCase()));
  const matchedHighRiskBrands = highRiskBrands.filter((b) => corpus.includes(b.toLowerCase()));

  const flags = {
    ...parsed.flags,
    prohibited: Boolean(parsed.flags.prohibited || matchedProhibited.length > 0),
  };

  return {
    draft: {
      title: titleClaim.text,
      description: descClaim.text,
      category: categoryName,
      condition,
      attributes: cleanAttributes,
      tags: cleanTags,
    },
    confidence: parsed.confidence,
    evidence: Object.fromEntries(
      Object.entries(parsed.evidence || {}).map(([k, v]) => [k, sanitizeText(v, 200)])
    ),
    flags,
    riskHints: {
      prohibitedKeywordHit: matchedProhibited.length > 0,
      highRiskBrands: matchedHighRiskBrands,
      claimStripped: titleClaim.stripped || descClaim.stripped,
    },
    photoTips: (parsed.photoTips || []).map((t) => sanitizeText(t, 180)).filter(Boolean),
    promptVersion: 'listing.v1',
  };
}

module.exports = {
  aiOutputSchema,
  sanitizeText,
  stripAuthenticityClaims,
  postProcessListingResult,
};
