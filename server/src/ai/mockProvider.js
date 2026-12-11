const { AIProvider } = require('./provider');

class MockProvider extends AIProvider {
  constructor() {
    super({ name: 'mock', model: 'mock-listing-v1' });
  }

  async analyzeListingImages({ images = [], hint = '', categories = [] }) {
    const lowerHint = String(hint || '').toLowerCase();

    // Detect negative/safety test fixtures deterministically
    const isProhibited = lowerHint.includes('prohibited_fixture') || lowerHint.includes('replica');
    const isMultiple = lowerHint.includes('multiple_fixture');
    const isNoItem = lowerHint.includes('no_item_fixture') || lowerHint.includes('no item');

    let category = 'Cameras';
    let title = 'Vintage 35mm Rangefinder Camera Body';
    let brand = 'Leica';
    let model = 'M3';
    let condition = 'good';
    let attributes = {
      brand: 'Leica',
      model: 'M3',
      mount: 'M-Mount',
      format: '35mm Film',
      includesLens: false,
    };

    if (lowerHint.includes('watch')) {
      category = 'Watches';
      title = 'Mechanical Chronograph Wristwatch';
      brand = 'Omega';
      model = 'Speedmaster';
      attributes = { brand: 'Omega', model: 'Speedmaster', movement: 'Manual Wind', caseSizeMm: 42, boxAndPapers: false };
    } else if (lowerHint.includes('sneaker') || lowerHint.includes('shoe')) {
      category = 'Sneakers';
      title = 'High-Top Leather Basketball Sneakers';
      brand = 'Nike';
      model = 'Air Jordan 1';
      attributes = { brand: 'Nike', model: 'Air Jordan 1', sizeUs: 10, colorway: 'Red/Black/White', originalBox: true };
    } else if (lowerHint.includes('guitar') || lowerHint.includes('instrument')) {
      category = 'Guitars/Instruments';
      title = 'Sunburst Solid-Body Electric Guitar';
      brand = 'Fender';
      model = 'Stratocaster';
      attributes = { brand: 'Fender', model: 'Stratocaster', bodyFinish: 'Sunburst', strings: 6 };
    } else if (lowerHint.includes('console') || lowerHint.includes('game')) {
      category = 'Consoles/Games';
      title = 'Retro Handheld Game Console 128GB';
      brand = 'Nintendo';
      model = 'Handheld';
      attributes = { brand: 'Nintendo', model: 'Handheld', storageGb: 128 };
    } else if (lowerHint.includes('phone') || lowerHint.includes('smartphone')) {
      category = 'Phones';
      title = 'Unlocked Smartphone 256GB';
      brand = 'Apple';
      model = 'iPhone';
      attributes = { brand: 'Apple', model: 'iPhone', storageGb: 256, unlocked: true };
    } else if (categories.length > 0 && !categories.includes(category)) {
      category = categories[0];
    }

    if (isNoItem) {
      return {
        draft: {
          title: null,
          description: 'No clearly identifiable sellable item is visible in the provided photos.',
          category: 'Other',
          condition: 'good',
          attributes: {},
          tags: [],
        },
        confidence: { title: 0.1, category: 0.2, condition: 0.1 },
        evidence: { title: 'No primary subject visible in frame' },
        flags: {
          prohibited: false,
          multipleItems: false,
          noItem: true,
          possibleFace: false,
          possibleDocument: false,
        },
        photoTips: ['Take a clear photo of the item centered in good lighting.'],
        tokensIn: 120 * Math.max(1, images.length),
        tokensOut: 95,
        costEstimateMicros: 500,
      };
    }

    return {
      draft: {
        title,
        description: `Visible item appears to be a ${brand} ${model} in ${condition} cosmetic condition based on the uploaded photos. Review all specifications before publishing.`,
        category,
        condition,
        attributes,
        tags: [category.toLowerCase(), brand.toLowerCase()],
      },
      confidence: {
        title: 0.9,
        category: 0.92,
        condition: 0.72,
        description: 0.85,
      },
      evidence: {
        title: `Visible engravings and body silhouette consistent with ${brand} ${model}`,
        category: `Primary object matches ${category}`,
        condition: 'Light surface wear visible on edges',
      },
      flags: {
        prohibited: isProhibited,
        multipleItems: isMultiple,
        noItem: false,
        possibleFace: lowerHint.includes('face_fixture'),
        possibleDocument: lowerHint.includes('document_fixture'),
      },
      photoTips:
        images.length < 2
          ? ['Add additional angles (back, serial plate, or any visible flaws).']
          : [],
      tokensIn: 180 * Math.max(1, images.length),
      tokensOut: 160,
      costEstimateMicros: 800,
    };
  }

  async regenerateField({ field, currentDraft = {}, tone = 'concise' }) {
    const title = currentDraft.title || 'Collectible Item';
    if (field === 'title') {
      return {
        value: tone === 'detailed' ? `${title} — Complete Collector Lot` : title,
        tokensIn: 80,
        tokensOut: 25,
        costEstimateMicros: 150,
      };
    }
    if (field === 'tags') {
      return {
        value: [String(currentDraft.category || 'auction').toLowerCase(), 'vintage', 'collector'],
        tokensIn: 80,
        tokensOut: 20,
        costEstimateMicros: 120,
      };
    }
    const baseDesc = `Visible ${title} shown from the uploaded photos.`;
    const value =
      tone === 'detailed'
        ? `${baseDesc} Please inspect all photos carefully for cosmetic condition, included accessories, and markings.`
        : tone === 'friendly'
        ? `${baseDesc} Feel free to reach out before bidding if you have any questions!`
        : baseDesc;
    return {
      value,
      tokensIn: 90,
      tokensOut: 45,
      costEstimateMicros: 200,
    };
  }

  async healthCheck() {
    return { ok: true, provider: this.name, model: this.model };
  }
}

module.exports = MockProvider;
