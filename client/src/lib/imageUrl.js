export function optimizeImageUrl(url, width = 800) {
  if (!url || typeof url !== 'string') return url;
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width}/`);
  }
  return url;
}

export function buildSrcSet(url) {
  if (!url || typeof url !== 'string' || !url.includes('res.cloudinary.com')) {
    return undefined;
  }
  return [400, 800, 1200]
    .map((w) => `${optimizeImageUrl(url, w)} ${w}w`)
    .join(', ');
}
