#!/usr/bin/env node
/**
 * KAN-324 (Part A): make every self-referencing URL the FINAL 200 URL.
 *
 * The site serves at https://agroverse.shop/<path>/ . A canonical naming
 * https://www.agroverse.shop/<path> therefore points at a URL that 301-redirects
 * TWICE (www -> apex, then apex -> trailing slash), which is a weak ranking
 * signal: Search Console indexes each variant as its own page.
 *
 * This script rewrites, idempotently:
 *   1. <link rel="canonical">   -> apex host + trailing slash
 *   2. <meta property="og:url"> -> apex host + trailing slash
 *   3. internal hrefs ending in index.html -> the folder URL (fragment kept)
 *   4. absolute www.agroverse.shop links -> apex
 *
 * It refuses to touch a canonical that already points at another host (e.g. the
 * agl15 spreadsheet-backed page) -- that is a deliberate external canonical.
 *
 * Usage:
 *   node scripts/normalize-canonical-urls.js            # rewrite in place
 *   node scripts/normalize-canonical-urls.js --check    # exit 1 if anything would change (CI)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APEX = 'https://agroverse.shop';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name === 'index.html') out.push(full);
  }
  return out;
}

/**
 * Normalize an absolute agroverse URL to the final 200 form:
 * apex host, and a trailing slash on a non-empty path.
 * Returns null for any other host (leave it alone).
 */
function normalizeAbsolute(url) {
  let m = url.match(/^https:\/\/(www\.)?agroverse\.shop(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i);
  if (!m) return null;
  let pathname = m[2] || '/';
  const query = m[3] || '';
  const hash = m[4] || '';
  if (!pathname.endsWith('/')) pathname += '/';
  return APEX + pathname + query + hash;
}

/** Rewrite one href value: absolute agroverse URL, or index.html -> folder URL. */
function normalizeHref(value, stats) {
  const abs = normalizeAbsolute(value);
  if (abs) {
    if (abs !== value) stats.links += 1;
    return abs;
  }
  // index.html (optionally with a fragment/query) -> the folder URL itself.
  // Only for relative links: an absolute non-agroverse link is left alone.
  if (/^(?!https?:)/i.test(value) && /(^|\/)index\.html(\?[^#]*)?(#.*)?$/i.test(value)) {
    const rewritten = value.replace(/(^|\/)index\.html(\?[^#]*)?(#.*)?$/i, (_m, lead, q, h) => {
      return (lead || './') + (q || '') + (h || '');
    });
    if (rewritten !== value) stats.links += 1;
    return rewritten;
  }
  return value;
}

function processFile(file, stats) {
  const original = fs.readFileSync(file, 'utf8');
  let html = original;

  // 1 & 2. canonical + og:url -- rewrite the URL inside the tag, order-agnostic.
  const tagRe = /<link\b[^>]*\brel=["']canonical["'][^>]*>|<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/gi;
  html = html.replace(tagRe, (tag) => {
    const attr = /\bhref=["']([^"']*)["']|\bcontent=["']([^"']*)["']/i;
    const m = tag.match(attr);
    if (!m) return tag;
    const current = m[1] !== undefined ? m[1] : m[2];
    const next = normalizeAbsolute(current);
    if (next === null) {
      // A deliberate external canonical (e.g. agl15 -> Google Sheets). Leave it.
      if (!/agroverse\.shop/i.test(current)) stats.external += 1;
      return tag;
    }
    if (next !== current) stats.canonicals += 1;
    return tag.replace(m[0], m[0].replace(current, next));
  });

  // 3 & 4. every href.
  html = html.replace(/\bhref=(["'])([^"']*)\1/gi, (full, q, value) => {
    const next = normalizeHref(value, stats);
    return next === value ? full : `href=${q}${next}${q}`;
  });

  if (html !== original) {
    stats.files += 1;
    if (!stats.check) fs.writeFileSync(file, html, 'utf8');
  }
  if (!/rel=["']canonical["']/i.test(html)) stats.no_canonical.push(path.relative(ROOT, file));
  return html !== original;
}

/**
 * sitemap.xml lists only canonical 200 URLs: same apex + trailing-slash rule.
 * Only <loc> values are touched; lastmod/changefreq/priority and the auto-blog
 * markers are left byte-identical so scripts/generate-sitemap.js --check agrees.
 */
function normalizeSitemap(stats) {
  const sm = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(sm)) return;
  const original = fs.readFileSync(sm, 'utf8');
  const html = original.replace(/(<loc>)([^<]*)(<\/loc>)/g, (full, open, url, close) => {
    const next = normalizeAbsolute(url.trim());
    if (next === null || next === url) return full;
    stats.sitemap += 1;
    return open + next + close;
  });
  if (html !== original) {
    stats.files += 1;
    if (!stats.check) fs.writeFileSync(sm, html, 'utf8');
  }
}

function main() {
  const check = process.argv.includes('--check');
  const files = walk(ROOT).sort();
  const stats = { files: 0, canonicals: 0, links: 0, external: 0, sitemap: 0, check, no_canonical: [] };
  for (const file of files) processFile(file, stats);
  normalizeSitemap(stats);

  console.log(
    `${check ? 'would change' : 'changed'} ${stats.files}/${files.length} files; ` +
      `${stats.canonicals} canonical/og:url, ${stats.links} links; ` +
      `${stats.sitemap} sitemap <loc>, ${stats.external} external canonicals left alone`
  );
  if (stats.no_canonical.length) {
    console.log(`no canonical (${stats.no_canonical.length}): ${stats.no_canonical.join(', ')}`);
  }
  if (check && stats.files > 0) process.exit(1);
}

main();
