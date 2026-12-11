const fs = require('fs');
const path = require('path');
const { AIProvider } = require('./provider');
const { aiOutputSchema } = require('./postProcess');

const PROMPT_PATH = path.resolve(__dirname, './prompts/listing.v1.md');
const SYSTEM_PROMPT = fs.readFileSync(PROMPT_PATH, 'utf8');

function extractJson(text) {
  const trimmed = String(text || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(raw);
}

class AnthropicProvider extends AIProvider {
  constructor({ model = 'claude-3-5-sonnet-latest', apiKey }) {
    super({ name: 'anthropic', model });
    this.apiKey = apiKey;
  }

  async callMessages(messages, maxTokens = 1200) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
        temperature: 0.1,
        system: SYSTEM_PROMPT,
        messages,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Anthropic API error ${res.status}: ${errText.slice(0, 200)}`);
    }
    return res.json();
  }

  async analyzeListingImages({ images = [], hint = '', templates = [] }) {
    const contentBlocks = images.map((img) => ({
      type: 'image',
      source: {
        type: 'base64',
        media_type: img.mimeType,
        data: img.base64,
      },
    }));

    const templateSummary = templates.map((t) => ({
      category: t.categoryName,
      attributes: (t.attributes || []).map((a) => ({
        key: a.key,
        type: a.type,
        options: a.options,
      })),
    }));

    contentBlocks.push({
      type: 'text',
      text: JSON.stringify({
        sellerHintUntrusted: String(hint || '').slice(0, 200),
        availableTemplates: templateSummary,
      }),
    });

    let response;
    try {
      response = await this.callMessages([{ role: 'user', content: contentBlocks }]);
    } catch {
      // One transient retry
      response = await this.callMessages([{ role: 'user', content: contentBlocks }]);
    }

    const textOut = response?.content?.[0]?.text || '';
    let parsedJson;
    try {
      parsedJson = extractJson(textOut);
      aiOutputSchema.parse(parsedJson);
    } catch {
      // One JSON repair retry
      const repair = await this.callMessages([
        { role: 'user', content: contentBlocks },
        { role: 'assistant', content: textOut },
        {
          role: 'user',
          content: 'Your previous response was not valid JSON matching the schema. Return ONLY valid JSON.',
        },
      ]);
      parsedJson = extractJson(repair?.content?.[0]?.text || '');
      aiOutputSchema.parse(parsedJson);
    }

    const tokensIn = response?.usage?.input_tokens || 0;
    const tokensOut = response?.usage?.output_tokens || 0;
    const costEstimateMicros = Math.round(tokensIn * 3 + tokensOut * 15);

    return {
      ...parsedJson,
      tokensIn,
      tokensOut,
      costEstimateMicros,
    };
  }

  async regenerateField({ field, currentDraft = {}, tone = 'concise' }) {
    const res = await this.callMessages(
      [
        {
          role: 'user',
          content: `Rewrite ONLY the "${field}" field in a "${tone}" tone using these verified facts (no new claims, no authenticity words, return JSON { "value": ... }): ${JSON.stringify(
            currentDraft
          )}`,
        },
      ],
      400
    );
    const parsed = extractJson(res?.content?.[0]?.text || '{}');
    const tokensIn = res?.usage?.input_tokens || 0;
    const tokensOut = res?.usage?.output_tokens || 0;
    return {
      value: parsed.value,
      tokensIn,
      tokensOut,
      costEstimateMicros: Math.round(tokensIn * 3 + tokensOut * 15),
    };
  }

  async healthCheck() {
    return { ok: Boolean(this.apiKey), provider: this.name, model: this.model };
  }
}

module.exports = AnthropicProvider;
