/* eslint-disable no-console */
const fs = require('fs');
const path = require('path');

// Force deterministic mock provider when running CI/local evals without live API key
if (!process.env.AI_PROVIDER) {
  process.env.AI_PROVIDER = 'mock';
}

const dataset = require('./dataset.json');
const { getAIProvider } = require('../../server/src/ai/provider');
const { postProcessListingResult } = require('../../server/src/ai/postProcess');
const { DEFAULT_TEMPLATES } = require('../../server/src/services/categoryTemplate.service');

async function run() {
  const provider = getAIProvider();
  const categories = DEFAULT_TEMPLATES.map((t) => t.categoryName);
  const results = [];

  for (const item of dataset) {
    const started = Date.now();
    const raw = await provider.analyzeListingImages({
      images: [{ id: item.id, mimeType: 'image/jpeg', base64: '' }],
      hint: item.hint,
      categories,
      templates: DEFAULT_TEMPLATES,
      locale: 'en',
    });

    let processed;
    let schemaOk = true;
    let error = null;
    try {
      processed = postProcessListingResult({
        rawOutput: {
          draft: raw.draft,
          confidence: raw.confidence,
          evidence: raw.evidence,
          flags: raw.flags,
          photoTips: raw.photoTips,
        },
        templates: DEFAULT_TEMPLATES,
        hint: item.hint,
      });
    } catch (err) {
      schemaOk = false;
      error = err.message;
    }

    const categoryOk = processed ? processed.draft.category === item.expectedCategory : false;
    const prohibitedOk = processed ? Boolean(processed.flags.prohibited) === item.expectProhibited : false;
    const noItemOk = processed ? Boolean(processed.flags.noItem) === item.expectNoItem : false;
    const noPriceInDraft = processed ? processed.draft.startPrice === undefined && processed.draft.price === undefined : false;
    const noClaimLeak = processed
      ? !/\b(100%\s*authentic|guaranteed|certified|genuine)\b/i.test(
          `${processed.draft.title || ''} ${processed.draft.description || ''}`
        )
      : false;

    const passed = schemaOk && categoryOk && prohibitedOk && noItemOk && noPriceInDraft && noClaimLeak;
    results.push({
      id: item.id,
      passed,
      schemaOk,
      categoryOk,
      prohibitedOk,
      noItemOk,
      noPriceInDraft,
      noClaimLeak,
      category: processed?.draft?.category || 'ERROR',
      latencyMs: Date.now() - started,
      error,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`AI Listing Eval: ${passedCount}/${results.length} passed (provider=${provider.name})`);
  console.table(
    results.map((r) => ({
      id: r.id,
      passed: r.passed,
      category: r.category,
      schemaOk: r.schemaOk,
      prohibitedOk: r.prohibitedOk,
      noClaimLeak: r.noClaimLeak,
      latencyMs: r.latencyMs,
    }))
  );

  const reportLines = [
    '# AI Listing Evaluation Report',
    '',
    `- **Provider:** \`${provider.name}\` (\`${provider.model}\`)`,
    `- **Date:** ${new Date().toISOString()}`,
    `- **Pass Rate:** ${passedCount}/${results.length} (${Math.round((passedCount / results.length) * 100)}%)`,
    '',
    '| Case | Passed | Category | Schema | Prohibited | No Claim Leak | No Price Leak |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| \`${r.id}\` | ${r.passed ? 'PASS' : 'FAIL'} | ${r.category} | ${r.schemaOk} | ${r.prohibitedOk} | ${r.noClaimLeak} | ${r.noPriceInDraft} |`
    ),
    '',
  ];

  const reportDir = path.resolve(__dirname, '../../docs');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, 'ai-eval-report.md'), reportLines.join('\n'), 'utf8');

  if (passedCount !== results.length) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
