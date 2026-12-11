const env = require('../config/env');

class AIProvider {
  constructor({ name, model } = {}) {
    this.name = name || 'base';
    this.model = model || '';
  }

  async analyzeListingImages(_params) {
    throw new Error('analyzeListingImages() must be implemented by AIProvider subclass');
  }

  async regenerateField(_params) {
    throw new Error('regenerateField() must be implemented by AIProvider subclass');
  }

  async healthCheck() {
    return { ok: false, provider: this.name };
  }
}

function getAIProvider() {
  if (env.AI_PROVIDER === 'anthropic' && env.ANTHROPIC_API_KEY) {
    // Lazy-loaded in Phase 2 when AnthropicProvider is implemented
    try {
      const AnthropicProvider = require('./anthropicProvider');
      return new AnthropicProvider({ model: env.AI_MODEL, apiKey: env.ANTHROPIC_API_KEY });
    } catch {
      // Fall back to MockProvider if not yet available
    }
  }
  const MockProvider = require('./mockProvider');
  return new MockProvider();
}

module.exports = {
  AIProvider,
  getAIProvider,
};
