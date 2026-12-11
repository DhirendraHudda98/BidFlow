function maskName(name) {
  if (!name || typeof name !== 'string') return '***';
  const trimmed = name.trim();
  if (trimmed.length <= 2) {
    return `${trimmed[0] || '*'}*`;
  }
  const visibleStart = trimmed.slice(0, 2);
  const visibleEnd = trimmed.slice(-1);
  const stars = '*'.repeat(Math.min(4, Math.max(2, trimmed.length - 3)));
  return `${visibleStart}${stars}${visibleEnd}`;
}

module.exports = maskName;
