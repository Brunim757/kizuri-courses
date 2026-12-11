/** Nome de arquivo seguro a partir de um título. */
export function slugify(s = '', max = 60) {
  return String(s)
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max) || 'curso';
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sem acento, minúsculo — para busca. */
export function norm(s = '') {
  return String(s).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Colapsa espaços e apara. */
export function cleanText(s = '') {
  return String(s).replace(/\s+/g, ' ').trim();
}

export function decodeEntities(s = '') {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}
