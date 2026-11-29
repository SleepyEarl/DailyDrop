const { AppError } = require('../utils/errors');

class AiDiscoveryProxy {
  constructor(service, maxPerMinute = 20) {
    this.service = service;
    this.maxPerMinute = maxPerMinute;
    this.hits = new Map();
    this.cache = new Map();
  }

  checkRateLimit(key) {
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (this.hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= this.maxPerMinute) {
      throw new AppError(429, 'AI_RATE_LIMITED', 'Too many AI requests. Please try again shortly.');
    }
    recent.push(now);
    this.hits.set(key, recent);
  }

  async discover(clientKey, queryText, maxBudget = null) {
    this.checkRateLimit(clientKey);
    const cacheKey = `${String(queryText).trim().toLowerCase()}|${maxBudget ?? ''}`;
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 30_000) {
      return cached.value;
    }

    const result = await this.service.discover(queryText, maxBudget);
    this.cache.set(cacheKey, { ts: Date.now(), value: result });
    return result;
  }
}

module.exports = AiDiscoveryProxy;