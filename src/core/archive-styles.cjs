'use strict';
const { assetUrl } = require('./archive-assets.cjs');

const numeric = new Set(['font-size', 'line-height', 'letter-spacing', 'word-spacing', 'max-width', 'width',
  'height', 'max-height', 'border-width', 'border-radius', 'gap', 'column-gap', 'row-gap']);
const choices = {
  'font-style': ['normal', 'italic', 'oblique'],
  'font-weight': ['normal', 'bold', 'bolder', 'lighter', '100', '200', '300', '400', '500', '600', '700', '800', '900'],
  'text-align': ['left', 'right', 'center', 'justify', 'start', 'end'],
  'text-transform': ['uppercase', 'lowercase', 'capitalize', 'none'],
  'text-decoration': ['underline', 'line-through', 'overline', 'none'],
  'border-style': ['solid', 'dotted', 'dashed', 'double', 'none'],
  'white-space': ['normal', 'pre-wrap', 'pre-line'],
  'background-size': ['cover', 'contain', 'auto'],
  'background-repeat': ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'],
  'background-position': ['center', 'top', 'bottom', 'left', 'right'],
  'object-fit': ['cover', 'contain', 'fill', 'scale-down'],
  'list-style-type': ['disc', 'circle', 'square', 'decimal', 'lower-roman'],
  display: ['block', 'inline', 'inline-block', 'flex', 'inline-flex'],
  'flex-direction': ['column', 'row'],
  'flex-wrap': ['wrap', 'nowrap'],
  'align-items': ['center', 'start', 'end', 'stretch', 'flex-start', 'flex-end'],
  'justify-content': ['center', 'flex-start', 'flex-end', 'space-between', 'space-around']
};

function length(value) {
  return /^(?:0|auto|\d{1,4}(?:\.\d{1,3})?(?:px|em|rem|%))$/i.test(value);
}

function color(value) {
  return /^(?:#[a-f0-9]{3,4}|#[a-f0-9]{6}|#[a-f0-9]{8}|[a-z]{2,22}|rgba?\([\d., %]{5,36}\))$/i.test(value);
}

function safeValue(key, value) {
  if (/^(?:background(?:-color)?|color|border-color)$/.test(key)) return color(value);
  if (key === 'font-family') return /^[a-z0-9 ,'"-]{1,100}$/i.test(value) && !/["']/.test(value.replace(/(['"])[a-z0-9 -]+\1/gi, ''));
  if (/^(?:padding|margin)(?:-(?:top|bottom|left|right))?$/.test(key)) {
    const sizes = value.split(/\s+/);
    return sizes.length <= 4 && sizes.every(length);
  }
  if (numeric.has(key)) return length(value);
  if (/^border(?:-(?:top|bottom|left|right))?$/.test(key)) {
    const fields = value.split(/\s+/);
    return fields.length === 3 && length(fields[0]) && choices['border-style'].includes(fields[1]) && color(fields[2]);
  }
  return Object.hasOwn(choices, key) && choices[key].includes(value);
}

function declarations(body, base, origin) {
  const result = [];
  for (const pair of body.split(';', 36)) {
    const index = pair.indexOf(':');
    if (index < 1 || index > 45 || pair.length > 2100) continue;
    const key = pair.slice(0, index).trim().toLowerCase();
    const value = pair.slice(index + 1).trim();
    if (safeValue(key, value)) result.push({ key, value });
    else if (key === 'background-image' || key === 'background') {
      const match = /^url\(\s*["']?([^"'()<>\s\\]+)["']?\s*\)$/i.exec(value);
      const image = match && assetUrl(match[1], base, origin, 'image');
      if (image) result.push({ key: 'background-image', image });
    }
  }
  return result;
}

function selectorFor(raw) {
  const item = raw.trim().replace(/\s+/g, ' ');
  if (item === 'body' || item === 'html') return '.flowdm-document';
  if (item.length > 160 || !/^[a-zA-Z.#][a-zA-Z0-9._ >#-]*$/.test(item)) return null;
  const fields = item.split(' ');
  if (fields.length > 10 || fields.some(field => field !== '>' && !/^[A-Za-z.#][A-Za-z0-9._#-]*$/.test(field))) return null;
  return '.flowdm-document ' + item.replace(/^(?:html )?body /, '');
}

// Reconstruct simple rules from a narrow grammar. No imports, fonts, remote references,
// variables, escapes, pseudo-selectors or untrusted function calls reach the output.
function stripComments(text) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const open = text.indexOf('/*', start);
    if (open < 0) { chunks.push(text.slice(start)); break; }
    chunks.push(text.slice(start, open));
    const close = text.indexOf('*/', open + 2);
    if (close < 0) break;
    start = close + 2;
  }
  return chunks.join(' ');
}

function styleRules(text, base, origin) {
  const rules = [];
  const clean = stripComments(text);
  for (const raw of clean.split('}', 512)) {
    const index = raw.indexOf('{');
    if (index < 1 || raw.length > 12000 || raw.includes('{', index + 1)) continue;
    const selectors = raw.slice(0, index).split(',', 12).map(selectorFor).filter(Boolean);
    if (!selectors.length) continue;
    const values = declarations(raw.slice(index + 1), base, origin);
    if (values.length) rules.push({ selector: selectors.join(', '), values });
  }
  return rules;
}

const common = 'body{max-width:62rem;margin:0 auto;padding:1.5rem;font:16px/1.6 system-ui;color:#25344a;background:#fff;overflow-wrap:anywhere}' +
  'a{color:#1c5dba}img,table{max-width:100%}pre{white-space:pre-wrap}nav.flowdm-tools{display:flex;gap:1rem;flex-wrap:wrap;align-items:center;border-bottom:1px solid #dfe4ea;padding-bottom:1rem;margin-bottom:1.5rem;font-size:14px}' +
  '.flowdm-tools>strong{margin-right:auto;color:#45586e}.flowdm-document{overflow:auto}';

async function renderStyles(styles, assets) {
  let output = common;
  for (const style of styles) {
    if (style.url && !assets.styles.has(style.url)) {
      const text = await assets.load(style.url, 'css');
      if (text) assets.styles.set(style.url, styleRules(text, style.url, assets.origin));
    }
    const rules = style.rules || assets.styles.get(style.url) || [];
    for (const rule of rules) {
      let body = '';
      for (const item of rule.values) {
        const file = item.image ? await assets.load(item.image, 'image') : null;
        if (item.value || file) body += item.key + ':' + (file ? 'url("' + file + '")' : item.value) + ';';
      }
      if (body) output += '\n' + rule.selector + '{' + body + '}';
      if (output.length > 256 * 1024) return output;
    }
  }
  return output;
}

module.exports = { declarations, styleRules, renderStyles };
