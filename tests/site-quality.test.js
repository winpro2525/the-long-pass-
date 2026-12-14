const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'assets/app.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
const pages = ['index.html', 'works.html', 'notes.html', 'about.html', 'item.html', 'admin.html', 'privacy.html'];

function lastRule(selector) {
  const start = css.lastIndexOf(`${selector}{`);
  assert.notEqual(start, -1, `Missing CSS rule: ${selector}`);
  return css.slice(start + selector.length + 1, css.indexOf('}', start));
}

function property(rule, name) {
  const match = rule.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`));
  assert.ok(match, `Missing ${name} in CSS rule`);
  return match[1].trim();
}

function color(value) {
  const match = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  assert.ok(match, `Expected hex color, received ${value}`);
  const hex = match[1].length === 3 ? [...match[1]].map(char => char + char).join('') : match[1];
  return [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
}

function resolveColor(value, theme) {
  return value.startsWith('var(') ? property(theme, value.slice(4, -1)) : value;
}

function contrast(foreground, background) {
  const luminance = value => {
    const [red, green, blue] = color(value);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

test('light-theme text tokens meet WCAG AA on every light surface', () => {
  const light = lastRule(':root');
  const backgrounds = ['--bg', '--surface', '--surface-2'].map(name => property(light, name));
  for (const token of ['--muted', '--teal', '--accent']) {
    const foreground = property(light, token);
    for (const background of backgrounds) {
      assert.ok(contrast(foreground, background) >= 4.5, `${token} on ${background}: ${contrast(foreground, background).toFixed(2)}:1`);
    }
  }
});

test('dark-theme text tokens meet WCAG AA on every dark surface', () => {
  const dark = lastRule('[data-theme="dark"]');
  const backgrounds = ['--bg', '--surface', '--surface-2'].map(name => property(dark, name));
  for (const token of ['--muted', '--teal', '--accent']) {
    const foreground = property(dark, token);
    for (const background of backgrounds) {
      assert.ok(contrast(foreground, background) >= 4.5, `${token} on ${background}: ${contrast(foreground, background).toFixed(2)}:1`);
    }
  }
});

test('primary-button text remains readable in both themes', () => {
  const light = lastRule(':root');
  const dark = lastRule('[data-theme="dark"]');
  const button = lastRule('.button-primary');
  const darkButton = lastRule('[data-theme="dark"] .button-primary');
  assert.ok(contrast(resolveColor(property(button, 'color'), light), property(light, '--accent')) >= 4.5);
  assert.ok(contrast(resolveColor(property(darkButton, 'color'), dark), property(dark, '--accent')) >= 4.5);
});

test('all application pages provide a skip link and an in-page main landmark', () => {
  for (const file of pages) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /class="skip-link"[^>]*href="#main-content"|href="#main-content"[^>]*class="skip-link"/, `${file} has no skip link`);
    assert.match(html, /<main\b[^>]*id="main-content"/, `${file} has no skip-link target`);
  }
});

test('shareable pages include Open Graph and Twitter preview metadata', () => {
  for (const file of ['index.html', 'works.html', 'notes.html', 'about.html', 'item.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    for (const propertyName of ['og:title', 'og:description', 'og:url', 'og:image', 'twitter:card']) {
      assert.match(html, new RegExp(`(?:property|name)="${propertyName}"`), `${file} is missing ${propertyName}`);
    }
  }
});

test('the visible site brand is consistently LUNA without touching stored profile data', () => {
  for (const file of ['index.html', 'works.html', 'notes.html', 'about.html', 'item.html', 'admin.html', 'privacy.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /class="brand-mark">L<\/span>/, `${file} logo mark is not L`);
    assert.match(html, /<b>LUNA<\/b>/, `${file} brand label is not LUNA`);
    assert.doesNotMatch(html, /ذا لونغ باس/, `${file} still renders the old brand`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.short_name, 'LUNA');
  assert.match(manifest.name, /^LUNA/);
  assert.match(js, /document\.title = `\$\{item\.title\} — LUNA`/);
  assert.match(js, /display_name:'LUNA'/);
});

test('published posts use licensed real-photo covers in cards and article pages', () => {
  const coverSlugs = ['from-idea-to-homepage','calm-interface-colors-spacing','design-to-working-website','ai-news-december-2026'];
  for (const slug of coverSlugs) {
    assert.match(js, new RegExp(`'${slug}':\\['[^']+\\.jpg','https://www\\.pexels\\.com/`), `Missing licensed cover mapping for ${slug}`);
  }
  for (const file of ['idea-cover.jpg','colors-cover.jpg','website-cover.jpg','news-cover.jpg']) {
    assert.ok(fs.existsSync(path.join(root, 'assets', 'article-covers', file)), `Missing cover asset ${file}`);
  }
  assert.match(js, /function articleCover\(item\)/);
  assert.match(js, /const photo = articleCover\(item\)/);
  assert.match(js, /cover-photo-credit/);
});

test('published article sections render licensed real photographs with credits', () => {
  const keys = ['idea-overview','idea-goal','idea-visitor','idea-content','idea-wireframe','idea-review','color-overview','color-palette','color-contrast','color-spacing','color-mobile','color-review','code-overview','code-components','code-html','code-responsive','code-interaction','code-test','code-workflow'];
  for (const key of keys) assert.ok(js.includes(`'${key}':[`), `Missing illustration mapping for ${key}`);
  assert.match(js, /function renderArticleBody\(body\)/);
  assert.match(js, /function renderArticleIllustration\(key\)/);
  assert.match(js, /<figure class="article-illustration"><img class="article-illustration-photo"/);
  assert.match(js, /photo-credit/);
  assert.match(js, /escapeHtml\(info\[0\]\)/);
  assert.doesNotMatch(js, /ARTICLE_DRAWINGS/);
  for (const key of [...keys,'news-overview','news-workspace-agent','news-persistent-model','news-cryptography','news-risk-assessment']) {
    assert.ok(js.includes(`'${key}':['${key}.jpg'`), `Missing real-photo mapping for ${key}`);
    assert.ok(fs.existsSync(path.join(root, 'assets', 'article-photos', `${key}.jpg`)), `Missing photo asset for ${key}`);
  }
  for (const source of ['news-google-workspace','news-openai-reuters','news-crypto-joint-statement','news-anthropic-risk']) assert.ok(js.includes(`'${source}':[`), `Missing source link mapping for ${source}`);
  assert.match(js, /function renderArticleBody\(body\)/);
  assert.match(js, /function renderArticleIllustration\(key\)/);
  assert.match(js, /function renderArticleCopy\(text\)/);
  assert.match(js, /const sourceRef = line\.match/);
  assert.match(js, /class="article-source"/);
  assert.match(js, /renderArticleBody\(item\.body\)/);
  assert.match(css, /\.article-illustrated-section\{[^}]*grid-template-columns/);
  assert.match(css, /@media\(max-width:680px\)\{\.article-illustrated-section\{grid-template-columns:1fr/);
});

test('home tech bubbles travel to the LUNA title and return in a repeating loop', () => {
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(home, /<\/a>\s*<div class="tech-bubbles" aria-hidden="true"/);
  for (const phrase of ['فكّر، جرّب، ابتكر', 'اكتب أول سطر', 'كل خطأ يعلّمك', 'حوّل الفكرة إلى كود']) assert.ok(home.includes(phrase), `Missing tech bubble phrase: ${phrase}`);
  assert.match(css, /\.tech-bubble:nth-child\(1\)\{--bubble-start-x:5%;--bubble-start-y:24%\}/);
  assert.match(js, /function bindHeroBubbleJourney\(\)/);
  assert.match(js, /const target = \$\('#profile-name', hero \|\| document\)/);
  assert.match(js, /bubble\.animate\(\[/);
  assert.match(js, /translate3d\(\$\{travelX\}px,\$\{travelY\}px,18px\)/);
  assert.match(js, /duration, delay:-index \* duration \/ 4, iterations:Infinity/);
  assert.match(js, /const duration = reducedMotion \? 16000 : 12000/);
  assert.match(js, /easing:'cubic-bezier\(\.45,0,\.55,1\)'/);
  assert.match(js, /const impactDuration = duration \/ 4/);
  assert.match(js, /const neonShadow = '0 0 8px var\(--teal\), 0 0 22px var\(--teal\), 0 0 42px var\(--accent\)'/);
  assert.match(js, /const frameGlow = `\$\{baseBoxShadow\}.*0 0 18px 4px var\(--teal\)/);
  assert.match(js, /target\.animate\(\[/);
  assert.match(js, /hero\.animate\(\[/);
  assert.match(js, /if \(page === 'home'\) bindHeroBubbleJourney\(\)/);
});

test('the owner editor explains the profile details and sections of a case study', () => {
  const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  for (const section of ['تخصصك', 'طريقة عملك', 'المشكلة', 'دوري', 'العملية', 'الأدوات', 'النتيجة']) assert.ok(html.includes(section), `Missing owner guidance: ${section}`);
});

test('the visual hero and empty-work states keep a clear route to projects and profile', () => {
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(home, /class="hero-art" href="works\.html"/);
  assert.match(home, /نبذة وتواصل/);
  assert.match(js, /لا توجد أعمال منشورة حالياً\. يمكنك التعرّف على صاحب الموقع من صفحة النبذة\./);
});

test('interactive pages load the locally bundled Supabase client without a CDN dependency', () => {
  for (const file of ['index.html','works.html','notes.html','about.html','item.html','admin.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(html, /src="assets\/vendor\/supabase\.js"/);
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/@supabase/);
  }
  const supabaseSource = fs.readFileSync(path.join(root, 'assets/vendor/supabase.js'), 'utf8');
  assert.ok(supabaseSource.length > 100000);
  const vendorContext = { console, setTimeout, clearTimeout, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, fetch:global.fetch };
  vm.runInNewContext(supabaseSource, vendorContext);
  assert.equal(typeof vendorContext.supabase?.createClient, 'function');
  assert.match(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), /\.\/assets\/vendor\/supabase\.js/);
});

test('admin save and login flows restore controls after request failures', () => {
  assert.match(js, /admin-login-request-failed/);
  assert.match(js, /admin-item-save-request-failed/);
  assert.match(js, /admin-profile-save-request-failed/);
  assert.match(js, /button\.removeAttribute\('aria-busy'\); button\.textContent = originalLabel/);
  assert.match(js, /تعذّر الاتصال أثناء حفظ المحتوى/);
});

test('admins can attach arbitrary file types separately from the post cover', () => {
  const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  assert.match(html, /غلاف المنشور \(صورة أو فيديو\)/);
  assert.match(html, /name="attachments" type="file" accept="\*\/\*" multiple/);
  assert.match(js, /values\.getAll\('attachments'\)/);
  assert.match(js, /creator-attachments'\)\.upload/);
  assert.match(js, /creator_attachments\(id,original_name,mime_type,byte_size,created_at\)/);
  assert.match(js, /data-delete-attachment/);
  assert.ok(fs.existsSync(path.join(root, 'supabase/migrations/20261214081506_creator_attachments_private_downloads.sql')));
  assert.ok(fs.existsSync(path.join(root, 'supabase/functions/creator-download/index.ts')));
});

test('attachment objects stay private and downloads require the same visitor to like and comment', () => {
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261214081506_creator_attachments_private_downloads.sql'), 'utf8');
  const downloadFunction = fs.readFileSync(path.join(root, 'supabase/functions/creator-download/index.ts'), 'utf8');
  assert.match(migration, /values \('creator-attachments', 'creator-attachments', false/);
  assert.match(migration, /creator_attachments_storage_admin_insert/);
  assert.match(migration, /public\.is_admin\(\)/);
  assert.match(migration, /references public\.creator_items\(id\) on delete cascade/);
  assert.match(downloadFunction, /creator_likes/);
  assert.match(downloadFunction, /creator_comments/);
  assert.match(downloadFunction, /like_and_comment_required/);
  assert.match(downloadFunction, /is_published: "eq\.true"/);
  assert.match(downloadFunction, /expiresIn: 90/);
  assert.match(downloadFunction, /new URL\(`\$\{url\}\/storage\/v1\$\{signedPath\}`\)/);
  assert.match(downloadFunction, /signedUrl\.searchParams\.set\("download", downloadName\)/);
  assert.doesNotMatch(downloadFunction, /request\.headers\.get\("apikey"\) !== anonKey/);
  assert.match(js, /creator-download/);
  assert.match(js, /visitor_key:getVisitorKey\(\)/);
  assert.match(js, /download_url/);
});

test('admin dashboard sections have an accessible in-page navigation without changing auth hooks', () => {
  const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  for (const id of ['admin-login', 'admin-panel', 'admin-account', 'admin-owner-name', 'login-form', 'profile-form', 'item-form', 'admin-items', 'admin-comments']) assert.match(html, new RegExp(`id="${id}"`), `Missing admin hook: ${id}`);
  for (const id of ['profile-settings', 'content-editor', 'content-library', 'visitor-comments']) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing dashboard section: ${id}`);
    assert.match(html, new RegExp(`href="#${id}"`), `Missing dashboard navigation link: ${id}`);
  }
  assert.match(html, /class="active" href="#admin-panel" aria-current="page">عام/);
  assert.ok(html.indexOf('id="content-editor"') < html.indexOf('id="profile-settings"'));
  assert.ok(html.indexOf('id="visitor-comments"') < html.indexOf('id="content-library"'));
});

test('admin dashboard has dedicated small-screen layout rules', () => {
  assert.ok(css.includes('body[data-page="admin"]'));
  assert.ok(css.includes('@media(max-width:820px){\n  body[data-page="admin"] .admin-header'));
  assert.ok(css.includes('@media(max-width:560px){\n  body[data-page="admin"] .admin-main'));
});

test('admin forms group related fields into compact paired rows', () => {
  const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  assert.ok((html.match(/class="admin-form-grid"/g) || []).length >= 4);
  assert.match(css, /\.admin-form-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:560px\)[\s\S]*?\.admin-form-grid,\.admin-form-checks\{grid-template-columns:1fr\}/);
});

test('admin interactions keep section navigation current and restore layered 3D feedback', () => {
  const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  assert.match(html, /id="admin-login"[^>]*data-3d/);
  assert.match(html, /id="content-editor"[^>]*data-3d-strength="0\.55"/);
  assert.match(html, /id="profile-settings"[^>]*data-3d-strength="0\.55"/);
  assert.match(js, /new IntersectionObserver\(entries =>/);
  assert.match(js, /setActiveDashboardLink\(visible\[0\]\.target\.id\)/);
  assert.match(js, /link\.setAttribute\('aria-current', 'location'\)/);
  assert.match(css, /\.admin-card\[data-3d\]\.is-3d-active\{[^}]*rotateX\(var\(--tilt-x/);
  assert.match(css, /\.button-primary:hover\{[^}]*transform:translateY\(-2px\)/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?admin-actions button:hover[^}]*transform:none!important/);
});

test('admin canvas uses its own wider width and readable form scale', () => {
  assert.match(css, /body\[data-page="admin"\] \.admin-main\{[^}]*width:min\(1380px,calc\(100% - 48px\)\)/);
  assert.match(css, /body\[data-page="admin"\] \.stack-form label\{[^}]*font-size:\.9rem/);
  assert.match(css, /body\[data-page="admin"\] \.stack-form input,body\[data-page="admin"\] \.stack-form textarea,body\[data-page="admin"\] \.stack-form select\{[^}]*font-size:\.95rem/);
  assert.ok(css.includes('@media(max-width:1020px)'));
});

test('dynamic share URLs preserve the item ID understood by the existing route', () => {
  assert.match(js, /shareUrl\.searchParams\.set\('id', item\.id\)/);
});

test('3D pointer updates are coalesced and reduced motion still disables them', () => {
  function boot(reducedMotion = false) {
    const listeners = {};
    const frames = new Map();
    const styles = new Map();
    const classes = new Set();
    let frameId = 0;
    let rectReads = 0;
    const surface = {
      dataset: { '3dStrength':'0.5' },
      style: {
        setProperty: (name, value) => styles.set(name, value),
        removeProperty: name => styles.delete(name)
      },
      classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
      contains: () => false,
      getBoundingClientRect: () => { rectReads++; return { left:0, top:0, width:100, height:100 }; }
    };
    const sandbox = {
      document: {
        body: { dataset:{ page:'privacy' } },
        documentElement: { dataset:{} },
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: (name, listener) => { listeners[name] = listener; }
      },
      window: { matchMedia: query => ({ matches: query.includes('pointer: fine') || (reducedMotion && query.includes('reduce')) }) },
      navigator: {},
      localStorage: { getItem: () => '' },
      location: { hostname:'test' },
      requestAnimationFrame: callback => { const id = ++frameId; frames.set(id, callback); return id; },
      cancelAnimationFrame: id => frames.delete(id),
      queueMicrotask: callback => callback(),
      console: { info(){}, warn(){}, error(){} }
    };
    vm.runInNewContext(js, sandbox);
    return { listeners, frames, styles, classes, surface, getRectReads:() => rectReads };
  }

  const app = boot();
  for (const [clientX, clientY] of [[10, 10], [30, 40], [80, 20]]) {
    app.listeners.pointermove({ pointerType:'mouse', target:{ closest:() => app.surface }, clientX, clientY });
  }
  assert.equal(app.frames.size, 1);
  const [frame] = app.frames.values();
  app.frames.clear();
  frame();
  assert.equal(app.getRectReads(), 1);
  assert.equal(app.styles.get('--tilt-x'), '1.50deg');
  assert.equal(app.styles.get('--tilt-y'), '1.50deg');
  app.listeners.pointerout({ relatedTarget:null });
  assert.equal(app.classes.has('is-3d-active'), false);
  assert.equal(app.styles.has('--tilt-x'), false);

  const reduced = boot(true);
  assert.equal(reduced.listeners.pointermove, undefined);
});

test('visitor keys are validated as UUIDs before being reused for likes, comments, or downloads', () => {
  assert.match(js, /const VISITOR_UUID = \/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[1-8\]\[0-9a-f\]\{3\}-\[89ab\]\[0-9a-f\]\{3\}-\[0-9a-f\]\{12\}\$\/i/);
  assert.match(js, /if \(!VISITOR_UUID\.test\(visitorKey \|\| ''\)\)/);
  assert.match(js, /visitorKey = makeUuid\(\);\s*localStorage\.setItem\('tlp-visitor-v1', visitorKey\)/);
});

test('privacy disclosures match the shipped local Supabase client and external font', () => {
  const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
  assert.match(privacy, /مكتبة الاتصال من ملفات الموقع نفسه/);
  assert.doesNotMatch(privacy, /مكتبة الاتصال من <code>jsDelivr<\/code>/);
  assert.match(css, /fonts\.googleapis\.com/);
  assert.match(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), /tlp-creator-v36/);
});

test('comment submissions retain a visitor-based rate limit if proxy IP headers are missing and expose useful failure states', () => {
  const commentFunction = fs.readFileSync(path.join(root, 'supabase/functions/creator-comment/index.ts'), 'utf8');
  assert.match(commentFunction, /const rateLimitIdentity = address \? `ip:\$\{address\}` : `visitor:\$\{visitorKey\}`/);
  assert.match(commentFunction, /rateLimitIdentity\}\|\$\{day\}/);
  assert.doesNotMatch(commentFunction, /if \(!address\) return json\(503/);
  assert.doesNotMatch(commentFunction, /request\.headers\.get\("apikey"\) !== anonKey/);
  assert.doesNotMatch(commentFunction, /const anonKey = Deno\.env\.get\("SUPABASE_ANON_KEY"\)/);
  assert.match(js, /const failure = await response\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);
  assert.match(js, /code === 'comment_rejected'/);
  assert.match(js, /response\.status >= 500/);
});
