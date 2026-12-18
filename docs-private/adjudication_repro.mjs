// Reproduction for adjudication: compare fixed vs each single-defect variant (local dev server).
import { createRequire } from 'module';
// Run from the project root with the dev server on :5173:  node docs-private/adjudication_repro.mjs
const require = createRequire(process.cwd() + '/package.json');
const { chromium } = require('@playwright/test');

const BASE = 'http://localhost:5173';
const browser = await chromium.launch({ channel: 'chrome' });
const out = { browser: browser.version(), results: {} };

async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-TW', reducedMotion: 'reduce' });
  return [ctx, await ctx.newPage()];
}
const tid = (p, id) => p.locator(`[data-testid="${id}"]`);
const active = p => p.evaluate(() => { const a = document.activeElement; return a === document.body ? 'body' : (a.getAttribute('data-testid') || a.id || a.tagName + ':' + (a.textContent || '').slice(0, 20)); });
async function axName(p, id) {
  const h = await tid(p, id).elementHandle();
  const snap = await p.accessibility?.snapshot?.({ root: h }).catch(() => null);
  return snap ? snap.name : null;
}
function lum(c) { const m = c.match(/\d+(\.\d+)?/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); }
async function contrast(p, id) {
  return p.evaluate(sel => {
    const el = document.querySelector(sel);
    const cs = getComputedStyle(el);
    let n = el, bg = 'rgba(0, 0, 0, 0)';
    while (n && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) { bg = getComputedStyle(n).backgroundColor; n = n.parentElement; }
    return { color: cs.color, bg, size: cs.fontSize };
  }, `[data-testid="${id}"]` + (id === 'error-summary' ? ' p' : ''));
}
const ratio = c => { const a = lum(c.color), b = lum(c.bg); return +(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2)); };

async function run(v, fn) {
  const [ctx, p] = await fresh();
  try { return await fn(p, v); } catch (e) { return { error: String(e).slice(0, 200) }; } finally { await ctx.close(); }
}
const go = (p, v, s) => p.goto(`${BASE}/?variant=${v}&state=${s}`).then(() => p.locator('h1').first().waitFor());

const checks = {
  N01: async (p, v) => { await go(p, v, 'form-errors'); return { name: await tid(p, 'name').evaluate(e => e.getAttribute('aria-labelledby')), axName: await axName(p, 'name') }; },
  N02: async (p, v) => { await go(p, v, 'list'); return { ariaLabel: await tid(p, 'save-event').getAttribute('aria-label'), text: (await tid(p, 'save-event').innerText()).trim() }; },
  N03: async (p, v) => { await go(p, v, 'form-errors'); return { labelFor: await p.locator('label', { hasText: '電子郵件' }).getAttribute('for'), labels: await tid(p, 'email').evaluate(e => e.labels.length), axName: await axName(p, 'email') }; },
  V01: async (p, v) => { await go(p, v, 'list'); const c = await contrast(p, 'intro'); return { ...c, ratio: ratio(c) }; },
  V02: async (p, v) => { await go(p, v, 'form-errors'); const c = await contrast(p, 'email-hint'); return { ...c, ratio: ratio(c) }; },
  V03: async (p, v) => { await go(p, v, 'form-errors'); const c = await contrast(p, 'error-summary'); return { ...c, ratio: ratio(c) }; },
  O01: async (p, v) => { await go(p, v, 'form-errors'); await p.evaluate(() => document.activeElement.blur()); await p.locator('body').click({ position: { x: 1, y: 1 } }); const seq = []; for (let i = 0; i < 8; i++) { await p.keyboard.press('Tab'); seq.push(await active(p)); } return { tabSeq: seq, tabindex: await tid(p, 'email').getAttribute('tabindex') }; },
  O02: async (p, v) => { await go(p, v, 'detail'); await tid(p, 'agenda-toggle').focus(); await p.keyboard.press('Tab'); const first = await active(p); await p.keyboard.press('Enter'); return { firstAfterToggle: first, status: await p.locator('.steps + p[role=status]').innerText() }; },
  O03: async (p, v) => { await go(p, v, 'form-errors'); await tid(p, 'name').fill('測試'); await tid(p, 'email').fill('student@example.test'); await tid(p, 'email').focus(); await p.keyboard.press('Tab'); const a1 = await active(p); await p.keyboard.press('Tab'); const a2 = await active(p); return { afterEmail: [a1, a2] }; },
  K01: async (p, v) => { await go(p, v, 'list'); const t = tid(p, 'category-tech'); await t.focus(); await p.keyboard.press('Enter'); const enter = await t.getAttribute('aria-pressed'); await p.keyboard.press(' '); const space = await t.getAttribute('aria-pressed'); await t.click(); return { enter, space, mouse: await t.getAttribute('aria-pressed'), tag: await t.evaluate(e => e.tagName) }; },
  K02: async (p, v) => { await go(p, v, 'detail'); const t = tid(p, 'agenda-toggle'); await t.focus(); await p.keyboard.press('Enter'); const enter = await t.getAttribute('aria-expanded'); await p.keyboard.press(' '); const space = await t.getAttribute('aria-expanded'); const before = space; await t.click(); return { enter, space, mouseClickFrom: before, mouseAfter: await t.getAttribute('aria-expanded'), agendaVisible: await p.locator('#agenda').isVisible() }; },
  K03: async (p, v) => { await go(p, v, 'detail'); await tid(p, 'open-guide').focus(); await p.keyboard.press('Enter'); const r = []; for (const k of ['Tab', 'Shift+Tab', 'Escape', 'Tab', 'Tab']) { await p.keyboard.press(k); r.push(k + '→' + await active(p)); } return { seq: r, closeTabindex: await tid(p, 'close-guide').getAttribute('tabindex').catch(() => 'n/a') }; },
  F01: async (p, v) => { await go(p, v, 'detail'); await tid(p, 'open-guide').focus(); let a = ''; for (let i = 0; i < 40 && a !== 'enroll'; i++) { await p.keyboard.press('Tab'); a = await active(p); } return { reachedByTab: a === 'enroll', style: await tid(p, 'enroll').evaluate(e => { const c = getComputedStyle(e); return { outline: c.outlineStyle + ' ' + c.outlineWidth, boxShadow: c.boxShadow }; }) }; },
  F02: async (p, v) => { await go(p, v, 'dialog'); await tid(p, 'confirm-dialog').waitFor(); const a0 = await active(p); await p.keyboard.press('Tab'); return { onOpen: a0, afterTab: await active(p) }; },
  F03: async (p, v) => { const r = {}; for (const how of ['Escape', 'dialog-cancel', 'dialog-confirm']) { await go(p, v, 'dialog'); await tid(p, 'confirm-dialog').waitFor(); if (how === 'Escape') await p.keyboard.press('Escape'); else { await tid(p, how).focus(); await p.keyboard.press('Enter'); } r[how] = await active(p); } return r; },
  S01: async (p, v) => { await go(p, v, 'detail'); return { alt: await tid(p, 'venue-map').getAttribute('alt') }; },
  S02: async (p, v) => { await go(p, v, 'detail'); return { text: await tid(p, 'rules-link').innerText(), href: await tid(p, 'rules-link').getAttribute('href'), parentText: await tid(p, 'rules-link').evaluate(e => e.parentElement.textContent) }; },
  S03: async (p, v) => { await go(p, v, 'dialog'); await tid(p, 'confirm-dialog').waitFor(); await tid(p, 'dialog-confirm').click(); const s = tid(p, 'success'); return { role: await s.getAttribute('role'), live: await s.getAttribute('aria-live'), text: await s.innerText(), focus: await active(p) }; },
};

for (const [id, fn] of Object.entries(checks)) {
  out.results[id] = { fixed: await run('fixed', fn), variant: await run(id, fn) };
}
// Extras raised by C/D, checked on fixed version
out.extras = {
  filterCount_fixed: await run('fixed', async p => { await go(p, 'fixed', 'list'); const before = await p.locator('.section-heading .muted').innerText(); await tid(p, 'category-tech').click(); const cards = await p.locator('article.event-card, .cards > article').count(); return { before, after: await p.locator('.section-heading .muted').innerText(), cardsAfter: cards, liveRegions: await p.locator('[aria-live],[role=status],[role=alert]').count() }; }),
  emailFieldError_fixed: await run('fixed', async p => { await go(p, 'fixed', 'form-errors'); return { emailInvalid: await tid(p, 'email').getAttribute('aria-invalid'), emailDescribedby: await tid(p, 'email').getAttribute('aria-describedby'), consentInvalid: await tid(p, 'consent').getAttribute('aria-invalid'), summary: await tid(p, 'error-summary').innerText(), fieldErrors: await p.locator('.field-error').allInnerTexts() }; }),
  emailOnlyInvalid_fixed: await run('fixed', async p => { await go(p, 'fixed', 'form-errors'); await tid(p, 'name').fill('測試'); await tid(p, 'email').fill('bad'); await tid(p, 'review').click(); return { focus: await active(p), summary: await tid(p, 'error-summary').innerText(), fieldErrors: await p.locator('.field-error').allInnerTexts() }; }),
  all_dialog: await run('all', async p => { await go(p, 'all', 'dialog'); await tid(p, 'confirm-dialog').waitFor(); const a0 = await active(p); await p.keyboard.press('Tab'); const a1 = await active(p); await p.keyboard.press('Tab'); return { onOpen: a0, tab1: a1, tab2: await active(p) }; }),
  fixed_dialog_success_focus: await run('fixed', async p => { await go(p, 'fixed', 'dialog'); await tid(p, 'confirm-dialog').waitFor(); await tid(p, 'dialog-confirm').click(); return { focus: await active(p) }; }),
};
console.log(JSON.stringify(out, null, 1));
await browser.close();
