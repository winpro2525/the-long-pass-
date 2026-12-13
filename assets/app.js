(() => {
  'use strict';

  const CONFIG = Object.freeze({
    url: 'https://zlpxqwufqevkjomqohdp.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpscHhxd3VmcWV2a2pvbXFvaGRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ1NTMwMzksImV4cCI6MjExMDEyOTAzOX0.Yidf7PC0vrYkJy1DmrvYS2s-7-Cm_w24Q3CrU73ibI0',
    bucket: 'creator-media'
  });

  const log = (level, event, detail = '') => queueMicrotask(() => {
    if (level === 'debug' && location.hostname !== 'localhost') return;
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
    fn.call(console, `[creator:${level}] ${event}`, detail || '');
  });
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const slugify = value => {
    const slug = String(value || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return slug || `work-${Date.now().toString(36)}`;
  };
  const safeUrl = (value, mail = false) => {
    try {
      const url = new URL(value);
      return ['https:', 'http:', ...(mail ? ['mailto:'] : [])].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  };
  const mediaUrl = path => {
    if (!path) return '';
    if (/^https?:\/\//i.test(path)) return safeUrl(path);
    return db.storage.from(CONFIG.bucket).getPublicUrl(path).data.publicUrl;
  };
  let toastTimer;
  const toast = (message, error = false) => {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('error', error);
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 3200);
  };

  const page = document.body.dataset.page;
  const db = page === 'privacy' ? null : window.supabase?.createClient(CONFIG.url, CONFIG.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  let visitorKey;
  let items = [];
  let likeCounts = new Map();
  let likedItems = new Set();

  function makeUuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  function getVisitorKey() {
    if (visitorKey) return visitorKey;
    try {
      visitorKey = localStorage.getItem('tlp-visitor-v1');
      if (!visitorKey) { visitorKey = makeUuid(); localStorage.setItem('tlp-visitor-v1', visitorKey); }
    } catch { visitorKey = makeUuid(); }
    return visitorKey;
  }
  function getLikedItems() {
    try { return new Set(JSON.parse(localStorage.getItem('tlp-liked-v1') || '[]')); }
    catch { return new Set(); }
  }
  function saveLikedItems() {
    try { localStorage.setItem('tlp-liked-v1', JSON.stringify([...likedItems])); }
    catch { log('warn', 'like-state-not-persisted'); }
  }
  const formatDate = value => new Intl.DateTimeFormat('ar-DZ', { year:'numeric', month:'short', day:'numeric' }).format(new Date(value));
  const profileDefaults = { display_name:'LUNA', tagline:'مساحة للأعمال والأفكار الإبداعية', bio:'أشارك هنا تجاربي ومشاريعي الإبداعية.', avatar_path:'', contact_email:'', social_links:{} };

  async function loadProfile() {
    const { data, error } = await db.from('creator_profile').select('*').eq('id', 1).maybeSingle();
    if (error) { log('warn', 'profile-load-failed', error.code); return profileDefaults; }
    return { ...profileDefaults, ...(data || {}) };
  }
  function renderProfile(profile) {
    const name = $('#profile-name'); if (name) name.textContent = profile.display_name;
    const tagline = $('#profile-tagline'); if (tagline) tagline.textContent = profile.tagline;
    const bio = $('#profile-bio'); if (bio) bio.textContent = profile.bio;
    const aboutName = $('#about-name'); if (aboutName) aboutName.textContent = profile.display_name;
    const aboutTagline = $('#about-tagline'); if (aboutTagline) aboutTagline.textContent = profile.tagline;
    const aboutBio = $('#about-bio'); if (aboutBio) aboutBio.textContent = profile.bio;
    const avatar = $('#about-avatar');
    if (avatar && profile.avatar_path) {
      const url = mediaUrl(profile.avatar_path);
      if (url) avatar.innerHTML = `<img src="${escapeHtml(url)}" alt="" class="avatar-image">`;
    }
    const links = $('#social-links');
    if (links) {
      const entries = Object.entries(profile.social_links || {}).filter(([, url]) => safeUrl(url));
      if (profile.contact_email && safeUrl(`mailto:${profile.contact_email}`, true)) entries.unshift(['البريد الإلكتروني', `mailto:${profile.contact_email}`]);
      links.innerHTML = entries.map(([label, url]) => `<a href="${escapeHtml(safeUrl(url, true))}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`).join('');
    }
    const contactUrl = profile.contact_email ? safeUrl(`mailto:${profile.contact_email}`, true) : '';
    log('debug', 'profile-contact-cta-updated', contactUrl ? 'available' : 'unavailable');
    $$('[data-contact-email]').forEach(link => {
      link.classList.toggle('hidden', !contactUrl);
      if (contactUrl) link.href = contactUrl;
      else link.removeAttribute('href');
    });
  }

  async function loadItems() {
    const { data, error } = await db.from('creator_items').select('id,slug,kind,title,summary,body,media_path,external_url,is_featured,created_at').eq('is_published', true).order('is_featured', { ascending:false }).order('sort_order').order('created_at', { ascending:false });
    if (error) throw error;
    items = data || [];
    const [{ data: counts, error: countError }, { data: comments, error: commentError }] = await Promise.all([
      db.rpc('creator_like_counts'),
      db.from('creator_comments').select('item_id')
    ]);
    if (countError) log('warn', 'like-count-load-failed', countError.code);
    if (commentError) log('warn', 'comment-count-load-failed', commentError.code);
    likeCounts = new Map((counts || []).map(row => [row.item_id, Number(row.likes_count)]));
    const commentCounts = new Map();
    (comments || []).forEach(row => commentCounts.set(row.item_id, (commentCounts.get(row.item_id) || 0) + 1));
    return { items, commentCounts };
  }

  function coverMarkup(item) {
    const url = mediaUrl(item.media_path);
    if (url && /\.(mp4|webm)(\?|$)/i.test(url)) return `<video src="${escapeHtml(url)}" muted playsinline preload="metadata"></video>`;
    if (url) return `<img src="${escapeHtml(url)}" alt="" loading="lazy">`;
    return `<span class="cover-mark" aria-hidden="true">${item.kind === 'work' ? '✳' : '✎'}</span>`;
  }
  function cardMarkup(item, commentsCount = 0) {
    const liked = likedItems.has(item.id);
    const kind = item.kind === 'work' ? 'عمل إبداعي' : 'فكرة وملاحظة';
    return `<article class="content-card" data-3d data-3d-strength="1"><a class="cover" href="item.html?id=${encodeURIComponent(item.id)}" aria-label="افتح ${escapeHtml(item.title)}">${coverMarkup(item)}</a><div class="card-body"><span class="card-kind">${kind}</span><h3><a href="item.html?id=${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a></h3><p>${escapeHtml(item.summary || item.body)}</p><div class="card-meta"><span>${formatDate(item.created_at)} · ${commentsCount} تعليق</span><button class="like-button" type="button" data-like="${item.id}" aria-pressed="${liked}"><span aria-hidden="true">${liked ? '♥' : '♡'}</span><b data-like-count>${likeCounts.get(item.id) || 0}</b></button></div></div></article>`;
  }
  function renderCards(node, list, counts, emptyMessage, emptyLink = null) {
    if (!node) return;
    node.innerHTML = list.length ? list.map(item => cardMarkup(item, counts.get(item.id) || 0)).join('') : `<div class="empty-state"><p>${escapeHtml(emptyMessage)}</p>${emptyLink ? `<a class="text-link" href="${escapeHtml(emptyLink.href)}">${escapeHtml(emptyLink.label)}</a>` : ''}</div>`;
  }
  function renderPageItems(counts) {
    const works = items.filter(item => item.kind === 'work');
    const featured = works.filter(item => item.is_featured);
    renderCards($('#featured-grid'), (featured.length ? featured : works).slice(0, 3), counts, 'لا توجد أعمال منشورة حالياً. يمكنك التعرّف على صاحب الموقع من صفحة النبذة.', { href:'about.html', label:'نبذة وتواصل' });
    renderCards($('#latest-grid'), items.filter(item => item.kind === 'note').slice(0, 3), counts, 'ستظهر هنا الأفكار والمنشورات الجديدة.');
    renderCards($('#works-grid'), items.filter(item => item.kind === 'work'), counts, 'لا توجد أعمال منشورة حالياً. يمكنك التعرّف على صاحب الموقع من صفحة النبذة.', { href:'about.html', label:'نبذة وتواصل' });
    renderCards($('#notes-grid'), items.filter(item => item.kind === 'note'), counts, 'لا توجد منشورات حالياً.');
  }
  const ARTICLE_VISUALS = Object.freeze({
    'idea-overview':['الفكرة تتحول إلى مخطط أولي','bridge'],
    'idea-goal':['تحديد هدف الصفحة','target'],
    'idea-visitor':['فهم احتياج الزائر','visitor'],
    'idea-content':['ترتيب المحتوى بحسب الأولوية','order'],
    'idea-wireframe':['رسم تخطيط الصفحة','wireframe'],
    'idea-review':['مراجعة الصفحة قبل البرمجة','checklist'],
    'color-overview':['عناصر التوازن البصري','palette'],
    'color-palette':['اختيار لوحة ألوان محدودة','palette'],
    'color-contrast':['فحص تباين النص والخلفية','contrast'],
    'color-spacing':['تنظيم المسافات','spacing'],
    'color-mobile':['اختبار الواجهة على الهاتف','phone'],
    'color-review':['قائمة مراجعة الألوان والمسافات','checklist'],
    'code-overview':['الانتقال من التصميم إلى التنفيذ','bridge'],
    'code-components':['تقسيم الصفحة إلى مكونات','components'],
    'code-html':['بناء هيكل HTML واضح','document'],
    'code-responsive':['تنسيق متجاوب للشاشات','responsive'],
    'code-interaction':['تفاعل واضح وقابل للوصول','interaction'],
    'code-test':['اختبار الموقع قبل النشر','devices'],
    'code-workflow':['تسلسل التصميم والتنفيذ','workflow'],
    'news-overview':['أربع زوايا مهمة لمتابعة أخبار الذكاء الاصطناعي','workflow'],
    'news-workspace-agent':['وكلاء ذكاء اصطناعي يعملون عبر تطبيقات العمل','components'],
    'news-persistent-model':['المهام الممتدة تحتاج مراجعة وصلاحيات واضحة','interaction'],
    'news-cryptography':['الانتقال إلى تشفير ما بعد الكم يحتاج تخطيطاً','contrast'],
    'news-risk-assessment':['تقييم مخاطر الذكاء الاصطناعي والبحث الآلي','checklist']
  });
  const ARTICLE_SOURCES = Object.freeze({
    'news-google-workspace':['مدونة Google Workspace — Gemini agent وminis','https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace'],
    'news-openai-reuters':['Reuters — إطلاق GPT-6.3 Astra وتقييمات السلامة','https://www.reuters.com/business/openai-unveils-gpt-63-astra-it-seeks-keep-pace-with-anthropic-2026-12-11/'],
    'news-crypto-joint-statement':['بيان مشترك من Anthropic وOpenAI حول التشفير','https://www.anthropic.com/news/joint-statement-cryptography'],
    'news-anthropic-risk':['Anthropic — تحديث تقييم مخاطر AI R&D','https://www.anthropic.com/news/risk-report-updates']
  });
  const ARTICLE_DRAWINGS = Object.freeze({
    bridge:'<rect x="28" y="48" width="105" height="96" rx="12" fill="var(--surface-2)" stroke="var(--line)"/><rect x="42" y="62" width="77" height="12" rx="5" fill="var(--teal)"/><rect x="42" y="84" width="34" height="42" rx="5" fill="var(--accent)" opacity=".72"/><path d="M145 96h33m-10-10 10 10-10 10" fill="none" stroke="var(--teal)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M207 62h35M207 81h56M207 100h46M207 119h30" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"/>',
    target:'<circle cx="153" cy="96" r="55" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/><circle cx="153" cy="96" r="37" fill="none" stroke="var(--teal)" stroke-width="5"/><circle cx="153" cy="96" r="18" fill="none" stroke="var(--accent)" stroke-width="5"/><circle cx="153" cy="96" r="6" fill="var(--amber)"/><path d="m236 43-63 48m0 0 4-20m-4 20 20-2" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    visitor:'<circle cx="111" cy="77" r="22" fill="var(--amber)"/><path d="M67 150c4-29 20-44 44-44s40 15 44 44" fill="var(--teal)" opacity=".82"/><path d="M175 53h91a10 10 0 0 1 10 10v37a10 10 0 0 1-10 10h-43l-22 18v-18h-26a10 10 0 0 1-10-10V63a10 10 0 0 1 10-10Z" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><path d="M195 75h53m-53 15h38" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"/>',
    order:'<rect x="47" y="45" width="205" height="33" rx="10" fill="var(--teal)" opacity=".86"/><rect x="66" y="92" width="168" height="28" rx="9" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/><rect x="84" y="134" width="132" height="22" rx="8" fill="var(--accent)" opacity=".74"/><path d="M150 79v11m0 30v11" stroke="var(--amber)" stroke-width="4" stroke-linecap="round"/>',
    wireframe:'<rect x="40" y="38" width="240" height="120" rx="12" fill="var(--surface)" stroke="var(--line)" stroke-width="3"/><path d="M40 62h240" stroke="var(--line)" stroke-width="3"/><circle cx="56" cy="50" r="4" fill="var(--accent)"/><circle cx="70" cy="50" r="4" fill="var(--amber)"/><rect x="58" y="75" width="90" height="28" rx="5" fill="var(--teal)" opacity=".7"/><rect x="160" y="75" width="100" height="28" rx="5" fill="var(--surface-2)" stroke="var(--line)"/><rect x="58" y="114" width="58" height="28" rx="5" fill="var(--accent)" opacity=".62"/><rect x="126" y="114" width="58" height="28" rx="5" fill="var(--surface-2)" stroke="var(--line)"/><rect x="194" y="114" width="66" height="28" rx="5" fill="var(--surface-2)" stroke="var(--line)"/>',
    checklist:'<rect x="82" y="38" width="166" height="120" rx="14" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/><path d="m103 69 7 7 13-15m-20 42 7 7 13-15m-20 42 7 7 13-15" fill="none" stroke="var(--teal)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M148 69h77m-77 42h77m-77 42h53" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"/>',
    palette:'<path d="M158 36c-60 0-105 39-105 84 0 34 26 54 56 54h18c12 0 18-12 12-22-7-12 2-24 16-24h20c38 0 62-20 62-47 0-25-34-45-79-45Z" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><circle cx="98" cy="91" r="11" fill="var(--teal)"/><circle cx="132" cy="68" r="11" fill="var(--accent)"/><circle cx="173" cy="66" r="11" fill="var(--amber)"/><circle cx="205" cy="91" r="11" fill="var(--teal)" opacity=".58"/><rect x="74" y="145" width="40" height="13" rx="6" fill="var(--teal)"/><rect x="121" y="145" width="40" height="13" rx="6" fill="var(--accent)"/><rect x="168" y="145" width="40" height="13" rx="6" fill="var(--amber)"/>',
    contrast:'<rect x="48" y="43" width="108" height="104" rx="13" fill="var(--surface)" stroke="var(--line)" stroke-width="3"/><rect x="164" y="43" width="108" height="104" rx="13" fill="var(--ink)"/><path d="M71 78h61m-61 20h45m-45 20h57" stroke="var(--ink)" stroke-width="7" stroke-linecap="round"/><path d="M187 78h61m-61 20h45m-45 20h57" stroke="var(--surface)" stroke-width="7" stroke-linecap="round"/><circle cx="154" cy="153" r="14" fill="var(--teal)"/>',
    spacing:'<rect x="67" y="45" width="186" height="105" rx="10" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><rect x="92" y="64" width="136" height="67" rx="8" fill="var(--surface)" stroke="var(--teal)" stroke-width="3"/><rect x="119" y="80" width="82" height="36" rx="6" fill="var(--accent)" opacity=".72"/><path d="M68 164h184m-168-7v14m32-14v9m32-9v14m32-14v9m32-14v14m32-14v9" stroke="var(--amber)" stroke-width="3" stroke-linecap="round"/>',
    phone:'<rect x="111" y="29" width="98" height="142" rx="19" fill="var(--surface-2)" stroke="var(--line)" stroke-width="4"/><rect x="122" y="49" width="76" height="20" rx="6" fill="var(--teal)"/><rect x="122" y="77" width="76" height="33" rx="6" fill="var(--surface)" stroke="var(--line)"/><rect x="122" y="118" width="34" height="34" rx="6" fill="var(--accent)" opacity=".7"/><rect x="164" y="118" width="34" height="34" rx="6" fill="var(--amber)" opacity=".72"/><circle cx="160" cy="38" r="3" fill="var(--muted)"/>',
    components:'<rect x="43" y="44" width="94" height="48" rx="9" fill="var(--teal)" opacity=".78"/><rect x="151" y="44" width="126" height="48" rx="9" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/><rect x="43" y="105" width="66" height="51" rx="9" fill="var(--accent)" opacity=".72"/><rect x="122" y="105" width="66" height="51" rx="9" fill="var(--amber)" opacity=".72"/><rect x="201" y="105" width="76" height="51" rx="9" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/><path d="M137 67h14M109 130h13m66 0h13" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>',
    document:'<path d="M93 34h93l39 39v87a10 10 0 0 1-10 10H93a10 10 0 0 1-10-10V44a10 10 0 0 1 10-10Z" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><path d="M186 35v39h38" fill="none" stroke="var(--line)" stroke-width="3"/><rect x="105" y="87" width="97" height="16" rx="5" fill="var(--teal)"/><path d="M105 119h101m-101 18h85" stroke="var(--accent)" stroke-width="6" stroke-linecap="round"/>',
    responsive:'<rect x="36" y="47" width="180" height="104" rx="10" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><rect x="49" y="60" width="154" height="76" rx="5" fill="var(--surface)"/><path d="M24 159h205l-16 12H41Z" fill="var(--teal)" opacity=".8"/><rect x="222" y="83" width="58" height="87" rx="12" fill="var(--surface-2)" stroke="var(--accent)" stroke-width="4"/><rect x="231" y="96" width="40" height="47" rx="5" fill="var(--surface)"/><circle cx="251" cy="159" r="3" fill="var(--accent)"/>',
    interaction:'<rect x="49" y="61" width="157" height="74" rx="14" fill="var(--teal)"/><rect x="67" y="82" width="121" height="31" rx="15" fill="var(--surface)"/><path d="m214 83 39 36-21 3 11 22-10 5-12-23-14 16Z" fill="var(--accent)" stroke="var(--surface)" stroke-width="3"/><path d="M227 49c13 4 22 13 25 25" fill="none" stroke="var(--amber)" stroke-width="5" stroke-linecap="round"/>',
    devices:'<rect x="39" y="51" width="157" height="98" rx="9" fill="var(--surface-2)" stroke="var(--line)" stroke-width="3"/><rect x="51" y="63" width="133" height="69" rx="4" fill="var(--teal)" opacity=".65"/><path d="M27 157h181l-14 11H42Z" fill="var(--line)"/><rect x="220" y="69" width="55" height="91" rx="12" fill="var(--surface-2)" stroke="var(--accent)" stroke-width="4"/><path d="m226 105 10 10 20-24" fill="none" stroke="var(--teal)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
    workflow:'<path d="M83 98h61m30 0h61" stroke="var(--line)" stroke-width="6" stroke-linecap="round"/><circle cx="65" cy="98" r="27" fill="var(--teal)"/><circle cx="160" cy="98" r="27" fill="var(--accent)"/><circle cx="255" cy="98" r="27" fill="var(--amber)"/><path d="m132 91 11 7-11 7m95-14 11 7-11 7" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
  });
  function renderArticleIllustration(key) {
    const info = ARTICLE_VISUALS[key];
    const drawing = ARTICLE_DRAWINGS[info?.[1]];
    if (!info || !drawing) return '';
    return `<figure class="article-illustration"><svg class="article-illustration-svg" viewBox="0 0 320 190" aria-hidden="true" focusable="false"><rect x="8" y="8" width="304" height="174" rx="22" fill="var(--surface)" stroke="var(--line)" stroke-width="2"/>${drawing}</svg><figcaption>${escapeHtml(info[0])}</figcaption></figure>`;
  }
  function renderArticleCopy(text) {
    const renderLine = line => {
      const sourceRef = line.match(/^\[\[source:([a-z0-9-]+)\]\]$/i);
      const source = sourceRef && ARTICLE_SOURCES[sourceRef[1].toLowerCase()];
      if (source) return `<p class="article-source"><a href="${escapeHtml(source[1])}" target="_blank" rel="noopener noreferrer">المصدر: ${escapeHtml(source[0])} ↗</a></p>`;
      return `<p>${escapeHtml(line)}</p>`;
    };
    return text.trim().split(/\n\s*\n/).map(block => {
      const lines = block.trim().split('\n').filter(Boolean);
      if (!lines.length) return '';
      const heading = lines[0].match(/^[٠-٩]+\.\s*(.+)$/u);
      if (heading) return `<h2>${escapeHtml(heading[1])}</h2>${lines.slice(1).map(renderLine).join('')}`;
      return lines.map(renderLine).join('');
    }).join('');
  }
  function renderArticleBody(body) {
    if (!/\[\[visual:[a-z0-9-]+\]\]/i.test(String(body || ''))) return escapeHtml(body || '');
    const parts = String(body).split(/\[\[visual:([a-z0-9-]+)\]\]/i);
    let sections = '';
    if (parts[0].trim()) sections += `<section class="article-illustrated-section"><div class="article-copy">${renderArticleCopy(parts[0])}</div></section>`;
    for (let i = 1; i < parts.length; i += 2) {
      const key = parts[i].toLowerCase();
      const copy = parts[i + 1] || '';
      sections += `<section class="article-illustrated-section"><div class="article-copy">${renderArticleCopy(copy)}</div>${renderArticleIllustration(key)}</section>`;
    }
    return `<div class="article-illustrated-body">${sections}</div>`;
  }

  function renderItem(item) {
    const root = $('#item-content');
    if (!root) return;
    const kind = item.kind === 'work' ? 'عمل إبداعي' : 'فكرة وملاحظة';
    const url = mediaUrl(item.media_path);
    const media = url ? (/\.(mp4|webm)(\?|$)/i.test(url) ? `<video controls playsinline preload="metadata" src="${escapeHtml(url)}"></video>` : `<img src="${escapeHtml(url)}" alt="${escapeHtml(item.title)}">`) : '';
    const external = safeUrl(item.external_url || '');
    root.innerHTML = `<p class="eyebrow">${kind} · ${formatDate(item.created_at)}</p><h1>${escapeHtml(item.title)}</h1><p class="item-summary">${escapeHtml(item.summary)}</p>${media ? `<div class="item-media">${media}</div>` : ''}<div class="item-body">${renderArticleBody(item.body)}</div>${external ? `<p><a class="button button-secondary" href="${escapeHtml(external)}" target="_blank" rel="noopener noreferrer">زيارة رابط العمل</a></p>` : ''}`;
    document.title = `${item.title} — LUNA`;
    const shareDescription = String(item.summary || item.body || 'عمل إبداعي من LUNA.').slice(0, 200);
    const shareUrl = new URL(location.href); shareUrl.searchParams.set('id', item.id);
    const shareImage = url && /\.(avif|jpe?g|png|webp)(\?|$)/i.test(url) ? url : new URL('icons/icon-512.png', location.href).href;
    const setMeta = (selector, value) => { const node = $(selector); if (node) node.content = value; };
    setMeta('meta[name="description"]', shareDescription);
    setMeta('meta[property="og:title"]', document.title);
    setMeta('meta[property="og:description"]', shareDescription);
    setMeta('meta[property="og:url"]', shareUrl.href);
    setMeta('meta[property="og:image"]', shareImage);
    const like = $('[data-like]');
    if (like) setLikeButton(like, item.id, likeCounts.get(item.id) || 0);
  }
  function setLikeButton(button, id, count) {
    const active = likedItems.has(id);
    button.dataset.like = id;
    button.setAttribute('aria-pressed', String(active));
    const icon = $('span', button); if (icon) icon.textContent = active ? '♥' : '♡';
    const counter = $('[data-like-count]', button); if (counter) counter.textContent = new Intl.NumberFormat('ar-DZ').format(count);
  }

  async function loadComments(itemId) {
    const box = $('#comments-list');
    if (!box) return;
    box.innerHTML = '<p class="muted">جارٍ تحميل التعليقات…</p>';
    const { data, error } = await db.from('creator_comments').select('id,author_name,body,created_at').eq('item_id', itemId).order('created_at', { ascending:false }).limit(100);
    if (error) { log('error', 'comments-load-failed', error.code); box.textContent = 'تعذّر تحميل التعليقات حالياً.'; return; }
    const count = $('#comments-count');
    if (count) count.textContent = new Intl.NumberFormat('ar-DZ').format(data.length);
    box.innerHTML = data.length ? data.map(comment => `<article class="comment" data-3d data-3d-strength="0.5"><div class="comment-head"><strong>${escapeHtml(comment.author_name || 'زائر')}</strong><time datetime="${escapeHtml(comment.created_at)}">${formatDate(comment.created_at)}</time></div><p>${escapeHtml(comment.body)}</p></article>`).join('') : '<p class="empty-state">كن أول من يشارك انطباعه عن هذا العمل.</p>';
  }
  async function submitComment(event, itemId) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (String(values.get('website') || '').trim()) return;
    const body = String(values.get('body') || '').trim();
    const author = String(values.get('author_name') || '').trim();
    if (!body || body.length > 1000 || author.length > 50) { toast('تحقق من طول الاسم والتعليق.', true); return; }
    try {
      const last = Number(localStorage.getItem('tlp-comment-at') || 0);
      if (Date.now() - last < 15000) { toast('انتظر قليلاً قبل إرسال تعليق آخر.', true); return; }
    } catch {}
    const button = $('button[type="submit"]', form); button.disabled = true;
    try {
      const response = await fetch(`${CONFIG.url}/functions/v1/creator-comment`, {
        method:'POST',
        headers:{ apikey:CONFIG.anonKey, Authorization:`Bearer ${CONFIG.anonKey}`, 'Content-Type':'application/json' },
        body:JSON.stringify({ item_id:itemId, visitor_key:getVisitorKey(), author_name:author || null, body })
      });
      if (!response.ok) {
        log('warn', 'comment-submit-failed', response.status);
        toast(response.status === 429 ? 'انتظر قليلاً قبل إرسال تعليق آخر.' : 'لم يُرسل التعليق؛ أعد المحاولة بعد قليل.', true);
        return;
      }
      try { localStorage.setItem('tlp-comment-at', String(Date.now())); } catch {}
      form.reset(); toast('تم نشر تعليقك.'); await loadComments(itemId);
    } catch (error) {
      log('warn', 'comment-request-unavailable', error.name);
      toast('تعذّر الاتصال بخدمة التعليقات.', true);
    } finally { button.disabled = false; }
  }

  async function toggleLike(button) {
    const id = button.dataset.like;
    if (!id || button.disabled) return;
    button.disabled = true;
    const { data, error } = await db.rpc('creator_toggle_like', { p_item_id:id, p_visitor_key:getVisitorKey() });
    button.disabled = false;
    if (error) { log('warn', 'like-submit-failed', error.code); toast('تعذّر تسجيل الإعجاب حالياً.', true); return; }
    const result = Array.isArray(data) ? data[0] : data;
    if (!result) { toast('تعذّر تحديث الإعجاب.', true); return; }
    if (result.liked) likedItems.add(id); else likedItems.delete(id);
    saveLikedItems();
    likeCounts.set(id, Number(result.likes_count));
    $$('[data-like]').filter(node => node.dataset.like === id).forEach(node => setLikeButton(node, id, Number(result.likes_count)));
  }

  async function loadPublic() {
    if (!db) { toast('تعذّر الاتصال بخدمة المحتوى.', true); return; }
    likedItems = getLikedItems();
    try {
      const [profile, result] = await Promise.all([loadProfile(), loadItems()]);
      renderProfile(profile);
      renderPageItems(result.commentCounts);
      const itemId = new URLSearchParams(location.search).get('id');
      if (document.body.dataset.page === 'item') {
        const item = items.find(entry => entry.id === itemId);
        if (!item) $('#item-content').innerHTML = '<div class="empty-state">هذا العمل غير متاح حالياً.</div>';
        else { renderItem(item); await loadComments(item.id); $('#comment-form')?.addEventListener('submit', event => submitComment(event, item.id)); }
      }
    } catch (error) {
      log('error', 'public-content-load-failed', error.code || error.name);
      $$('.content-grid').forEach(node => { node.innerHTML = '<p class="empty-state">تعذّر تحميل المحتوى. أعد المحاولة بعد قليل.</p>'; });
      const root = $('#item-content'); if (root) root.textContent = 'تعذّر تحميل هذا العمل حالياً.';
    }
  }

  function parseSocialLinks(value) {
    const links = {};
    String(value || '').split('\n').forEach(line => {
      const [label, url] = line.split('|').map(part => part.trim());
      if (label && safeUrl(url)) links[label.slice(0, 40)] = safeUrl(url);
    });
    return links;
  }
  function socialText(links) { return Object.entries(links || {}).map(([label, url]) => `${label} | ${url}`).join('\n'); }
  function setForm(form, values) {
    for (const [key, value] of Object.entries(values)) {
      const field = form.elements.namedItem(key);
      if (!field) continue;
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = value ?? '';
    }
  }

  async function adminStart() {
    const login = $('#admin-login'), panel = $('#admin-panel'), loginError = $('#login-error');
    const dashboardNav = $('.admin-dashboard-nav');
    const dashboardLinks = $$('a[href^="#"]', dashboardNav || document);
    const dashboardSections = dashboardLinks.map(link => $(link.getAttribute('href'))).filter(Boolean);
    const setActiveDashboardLink = id => dashboardLinks.forEach(link => {
      const active = link.getAttribute('href') === `#${id}`;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    const dashboardObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => Math.abs(a.boundingClientRect.top - 150) - Math.abs(b.boundingClientRect.top - 150));
      if (visible[0]) setActiveDashboardLink(visible[0].target.id);
    }, { rootMargin:'-14% 0px -68% 0px', threshold:[0, 0.15, 0.5] }) : null;
    dashboardLinks.forEach(link => link.addEventListener('click', () => setActiveDashboardLink(link.hash.slice(1))));
    const observeDashboardSections = () => {
      dashboardObserver?.disconnect();
      dashboardSections.forEach(section => dashboardObserver?.observe(section));
    };
    if (!db) { loginError.textContent = 'تعذّر الاتصال بخدمة الإدارة.'; return; }
    const showPanel = async session => {
      if (!session) { dashboardObserver?.disconnect(); login.classList.remove('hidden'); panel.classList.add('hidden'); $('#admin-account').classList.add('hidden'); return; }
      const { data: isAdmin, error: authorizationError } = await db.rpc('is_admin');
      if (authorizationError || isAdmin !== true) {
        log('warn', 'admin-authorization-failed', authorizationError?.code || 'not_admin');
        await db.auth.signOut(); loginError.textContent = 'هذا الحساب غير مخوّل لإدارة الموقع.'; return;
      }
      login.classList.add('hidden'); panel.classList.remove('hidden'); $('#admin-account').classList.remove('hidden');
      observeDashboardSections();
      await Promise.all([loadAdminProfile(), loadAdminItems()]);
      await loadAdminComments();
    };
    const { data } = await db.auth.getSession(); await showPanel(data.session);
    $('#login-form').addEventListener('submit', async event => {
      event.preventDefault(); loginError.textContent = '';
      const button = $('button[type="submit"]', event.currentTarget); button.disabled = true;
      const values = new FormData(event.currentTarget);
      const { data:result, error } = await db.auth.signInWithPassword({ email:String(values.get('email')).trim(), password:String(values.get('password')) });
      button.disabled = false;
      if (error) { log('warn', 'admin-login-failed', error.code); loginError.textContent = 'تعذّر تسجيل الدخول؛ تحقق من بيانات المالك.'; return; }
      await showPanel(result.session);
    });
    db.auth.onAuthStateChange((_event, session) => { if (!session) queueMicrotask(() => showPanel(null)); });
    $('#logout-button').addEventListener('click', async () => { await db.auth.signOut(); await showPanel(null); toast('تم تسجيل الخروج.'); });
    $('#item-form').addEventListener('submit', saveItem);
    $('#profile-form').addEventListener('submit', saveProfile);
    $('#reset-item').addEventListener('click', resetItemForm);
    $('#admin-items').addEventListener('click', handleItemAction);
    $('#admin-comments').addEventListener('click', handleCommentAction);
  }
  async function loadAdminProfile() {
    const { data, error } = await db.from('creator_profile').select('*').eq('id', 1).single();
    if (error) { log('error', 'admin-profile-load-failed', error.code); toast('تعذّر تحميل الملف التعريفي.', true); return; }
    setForm($('#profile-form'), { ...data, social_links:socialText(data.social_links) });
    const ownerName = String(data.display_name || 'LUNA').trim();
    $('#admin-owner-name').textContent = ownerName;
    $('#admin-owner-avatar').textContent = ownerName.charAt(0) || 'ل';
  }
  async function saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget; const values = new FormData(form);
    const payload = {
      id:1,
      display_name:String(values.get('display_name')).trim(),
      tagline:String(values.get('tagline')).trim(),
      bio:String(values.get('bio') || '').trim(),
      contact_email:String(values.get('contact_email') || '').trim() || null,
      avatar_path:safeUrl(String(values.get('avatar_path') || '')) || null,
      social_links:parseSocialLinks(values.get('social_links')),
      updated_at:new Date().toISOString()
    };
    const { error } = await db.from('creator_profile').upsert(payload);
    if (error) { log('error', 'admin-profile-save-failed', error.code); toast('تعذّر حفظ الملف التعريفي.', true); return; }
    $('#admin-owner-name').textContent = payload.display_name;
    $('#admin-owner-avatar').textContent = payload.display_name.charAt(0) || 'ل';
    toast('تم حفظ الملف التعريفي.');
  }
  function resetItemForm() {
    const form = $('#item-form'); form.reset(); form.elements.namedItem('id').value = '';
    $('#editor-title').textContent = 'إضافة عمل أو منشور';
  }
  async function saveItem(event) {
    event.preventDefault();
    const form = event.currentTarget; const values = new FormData(form); const button = $('button[type="submit"]', form);
    const old = items.find(item => item.id === values.get('id'));
    const payload = {
      kind:values.get('kind') === 'note' ? 'note' : 'work',
      title:String(values.get('title') || '').trim(),
      slug:slugify(values.get('slug') || values.get('title')),
      summary:String(values.get('summary') || '').trim(),
      body:String(values.get('body') || '').trim(),
      external_url:safeUrl(String(values.get('external_url') || '')) || null,
      is_featured:values.get('is_featured') === 'on',
      is_published:values.get('is_published') === 'on',
      updated_at:new Date().toISOString()
    };
    if (!payload.title) { toast('أدخل عنواناً للمحتوى.', true); return; }
    button.disabled = true;
    let uploadedPath = '';
    const file = values.get('media');
    if (file instanceof File && file.size) {
      const allowed = ['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm'];
      if (!allowed.includes(file.type) || file.size > 20 * 1024 * 1024) { button.disabled = false; toast('اختر صورة أو فيديو مدعوماً بحجم لا يتجاوز 20 ميغابايت.', true); return; }
      const extension = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      uploadedPath = `${crypto.randomUUID()}.${extension}`;
      const { error } = await db.storage.from(CONFIG.bucket).upload(uploadedPath, file, { contentType:file.type, upsert:false });
      if (error) { button.disabled = false; log('error', 'media-upload-failed', error.name); toast('تعذّر رفع الوسيط.', true); return; }
      payload.media_path = uploadedPath;
    } else if (old) payload.media_path = old.media_path;
    const query = old ? db.from('creator_items').update(payload).eq('id', old.id).select().single() : db.from('creator_items').insert(payload).select().single();
    const { data, error } = await query;
    button.disabled = false;
    if (error) {
      if (uploadedPath) await db.storage.from(CONFIG.bucket).remove([uploadedPath]);
      log('error', 'admin-item-save-failed', error.code);
      toast(error.code === '23505' ? 'هذا الرابط المختصر مستخدم؛ اختر رابطاً آخر.' : 'تعذّر حفظ المحتوى.', true);
      return;
    }
    if (old?.media_path && uploadedPath) await db.storage.from(CONFIG.bucket).remove([old.media_path]);
    log('info', 'content-saved', data.id);
    toast('تم حفظ المحتوى.'); resetItemForm(); await loadAdminItems();
  }
  async function loadAdminItems() {
    const { data, error } = await db.from('creator_items').select('*').order('created_at', { ascending:false });
    if (error) { log('error', 'admin-items-load-failed', error.code); toast('تعذّر تحميل مكتبة المحتوى.', true); return; }
    items = data || [];
    $('#admin-items').innerHTML = items.length ? items.map(item => `<div class="admin-row" data-3d data-3d-strength="0.45"><p><strong>${escapeHtml(item.title)}</strong><small>${item.kind === 'work' ? 'عمل إبداعي' : 'فكرة أو منشور'}<span class="status-pill ${item.is_published ? 'live' : ''}">${item.is_published ? 'منشور' : 'مسودة'}</span></small></p><div class="admin-actions"><button type="button" data-edit-item="${item.id}">تعديل</button><button type="button" class="danger" data-delete-item="${item.id}">حذف</button></div></div>`).join('') : '<p class="empty-state">أضف أول عمل أو منشور من النموذج أعلاه.</p>';
  }
  async function handleItemAction(event) {
    const edit = event.target.closest('[data-edit-item]');
    if (edit) {
      const item = items.find(entry => entry.id === edit.dataset.editItem); if (!item) return;
      setForm($('#item-form'), item); $('#editor-title').textContent = 'تعديل المحتوى'; $('#item-form').scrollIntoView({ behavior:'smooth', block:'start' }); return;
    }
    const remove = event.target.closest('[data-delete-item]');
    if (remove) {
      const item = items.find(entry => entry.id === remove.dataset.deleteItem); if (!item || !confirm(`حذف «${item.title}»؟`)) return;
      const { error } = await db.from('creator_items').delete().eq('id', item.id);
      if (error) { log('error', 'admin-item-delete-failed', error.code); toast('تعذّر حذف المحتوى.', true); return; }
      if (item.media_path) await db.storage.from(CONFIG.bucket).remove([item.media_path]);
      toast('تم حذف المحتوى.'); await Promise.all([loadAdminItems(), loadAdminComments()]);
    }
  }
  async function loadAdminComments() {
    const { data, error } = await db.from('creator_comments').select('id,item_id,author_name,body,created_at').order('created_at', { ascending:false }).limit(100);
    if (error) { log('error', 'admin-comments-load-failed', error.code); toast('تعذّر تحميل التعليقات.', true); return; }
    const titles = new Map(items.map(item => [item.id, item.title]));
    $('#admin-comments').innerHTML = data.length ? data.map(comment => `<div class="admin-row" data-3d data-3d-strength="0.45"><p class="admin-comment"><strong>${escapeHtml(comment.author_name || 'زائر')}</strong><small>${escapeHtml(titles.get(comment.item_id) || 'محتوى محذوف')} · ${formatDate(comment.created_at)}</small>${escapeHtml(comment.body)}</p><div class="admin-actions"><button class="danger" type="button" data-delete-comment="${comment.id}">حذف التعليق</button></div></div>`).join('') : '<p class="empty-state">لا توجد تعليقات حتى الآن.</p>';
  }
  async function handleCommentAction(event) {
    const button = event.target.closest('[data-delete-comment]'); if (!button || !confirm('حذف هذا التعليق؟')) return;
    const { error } = await db.from('creator_comments').delete().eq('id', button.dataset.deleteComment);
    if (error) { log('error', 'admin-comment-delete-failed', error.code); toast('تعذّر حذف التعليق.', true); return; }
    toast('تم حذف التعليق.'); await loadAdminComments();
  }

  function bind3DInteractions() {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches;
    if (reducedMotion || !finePointer) return;

    let activeSurface = null;
    let pendingPointer = null;
    let pointerFrame = 0;
    const resetSurface = () => {
      if (pointerFrame) { cancelAnimationFrame(pointerFrame); pointerFrame = 0; }
      pendingPointer = null;
      if (!activeSurface) return;
      activeSurface.classList.remove('is-3d-active');
      activeSurface.style.removeProperty('--tilt-x');
      activeSurface.style.removeProperty('--tilt-y');
      activeSurface.style.removeProperty('--pointer-x');
      activeSurface.style.removeProperty('--pointer-y');
      activeSurface = null;
    };
    const updateSurface = ({ surface, clientX, clientY }) => {
      if (activeSurface !== surface) { resetSurface(); activeSurface = surface; }
      const rect = surface.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const strength = Math.max(0.1, Math.min(1, Number(surface.dataset['3dStrength']) || 1));
      surface.style.setProperty('--tilt-x', `${((0.5 - y) * 10 * strength).toFixed(2)}deg`);
      surface.style.setProperty('--tilt-y', `${((x - 0.5) * 10 * strength).toFixed(2)}deg`);
      surface.style.setProperty('--pointer-x', `${(x * 100).toFixed(1)}%`);
      surface.style.setProperty('--pointer-y', `${(y * 100).toFixed(1)}%`);
      surface.classList.add('is-3d-active');
    };

    log('info', '3d-pointer-updates-frame-coalesced');
    document.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      const surface = event.target?.closest?.('[data-3d]');
      if (!surface) { resetSurface(); return; }
      pendingPointer = { surface, clientX:event.clientX, clientY:event.clientY };
      if (pointerFrame) return;
      pointerFrame = requestAnimationFrame(() => {
        pointerFrame = 0;
        const point = pendingPointer;
        pendingPointer = null;
        if (point) updateSurface(point);
      });
    });
    document.addEventListener('pointerout', event => {
      if (activeSurface && (!event.relatedTarget || !activeSurface.contains(event.relatedTarget))) resetSurface();
    });
  }

  function bindHeroBubbleJourney() {
    const hero = $('.hero');
    const target = $('#profile-name', hero || document);
    const bubbles = $$('.tech-bubble', hero || document);
    if (!hero || !target || !bubbles.length || typeof bubbles[0].animate !== 'function') return;

    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let animations = [];
    let resizeFrame = 0;
    const placeBubbles = () => {
      animations.forEach(animation => animation.cancel());
      animations = [];
      const heroRect = hero.getBoundingClientRect();
      const nameRange = document.createRange();
      nameRange.selectNodeContents(target);
      const nameRect = nameRange.getBoundingClientRect();
      if (!heroRect.width || !heroRect.height || !nameRect.width || !nameRect.height) return;

      const reducedMotion = Boolean(motionQuery?.matches);
      const duration = reducedMotion ? 16000 : 12000;
      const impactDuration = duration / 4;
      const nameStyle = getComputedStyle(target);
      const heroStyle = getComputedStyle(hero);
      const baseTextShadow = nameStyle.textShadow;
      const baseBoxShadow = heroStyle.boxShadow;
      const baseBorderColor = heroStyle.borderColor;
      const neonShadow = '0 0 8px var(--teal), 0 0 22px var(--teal), 0 0 42px var(--accent)';
      const frameGlow = `${baseBoxShadow}, 0 0 0 1px rgba(255,255,255,.9) inset, 0 0 18px 4px var(--teal), 0 0 42px 8px color-mix(in srgb,var(--accent) 60%,transparent)`;
      animations.push(target.animate([
        { textShadow:baseTextShadow, transform:'scale(1)', offset:0 },
        { textShadow:neonShadow, transform:'scale(1.045)', offset:.025 },
        { textShadow:'0 0 5px var(--teal), 0 0 14px var(--teal)', transform:'scale(1.018)', offset:.1 },
        { textShadow:baseTextShadow, transform:'scale(1)', offset:.22 },
        { textShadow:baseTextShadow, transform:'scale(1)', offset:1 }
      ], { duration:impactDuration, iterations:Infinity, easing:'ease-out' }));
      animations.push(hero.animate([
        { boxShadow:baseBoxShadow, borderColor:baseBorderColor, offset:0 },
        { boxShadow:frameGlow, borderColor:'var(--teal)', offset:.025 },
        { boxShadow:`${baseBoxShadow}, 0 0 10px 2px var(--teal)`, borderColor:'var(--teal)', offset:.1 },
        { boxShadow:baseBoxShadow, borderColor:baseBorderColor, offset:.22 },
        { boxShadow:baseBoxShadow, borderColor:baseBorderColor, offset:1 }
      ], { duration:impactDuration, iterations:Infinity, easing:'ease-out' }));
      const yOffsets = [-18, -18, 18, 18];
      bubbles.forEach((bubble, index) => {
        const bubbleRect = bubble.getBoundingClientRect();
        const side = index % 2 === 0 ? -1 : 1;
        const desiredX = nameRect.left + nameRect.width / 2 + side * (nameRect.width / 2 + bubbleRect.width * 0.38);
        const desiredY = nameRect.top + nameRect.height / 2 + yOffsets[index];
        const targetX = Math.max(heroRect.left + bubbleRect.width / 2 + 8, Math.min(heroRect.right - bubbleRect.width / 2 - 8, desiredX));
        const targetY = Math.max(heroRect.top + bubbleRect.height / 2 + 8, Math.min(heroRect.bottom - bubbleRect.height / 2 - 8, desiredY));
        const startX = bubbleRect.left + bubbleRect.width / 2;
        const startY = bubbleRect.top + bubbleRect.height / 2;
        const travelX = Math.round(targetX - startX);
        const travelY = Math.round(targetY - startY);
        animations.push(bubble.animate([
          { transform:'translate3d(0,0,0)', offset:0 },
          { transform:`translate3d(${travelX}px,${travelY}px,18px)`, offset:.5 },
          { transform:'translate3d(0,0,0)', offset:1 }
        ], { duration, delay:-index * duration / 4, iterations:Infinity, easing:'cubic-bezier(.45,0,.55,1)' }));
      });
    };

    const schedulePlacement = () => {
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        placeBubbles();
      });
    };
    schedulePlacement();
    document.fonts?.ready?.then(schedulePlacement).catch(() => {});
    window.addEventListener('resize', schedulePlacement, { passive:true });
    motionQuery?.addEventListener?.('change', schedulePlacement);
  }

  function startTheme() {
    let saved = '';
    try { saved = localStorage.getItem('tlp-theme') || ''; } catch { log('debug', 'theme-storage-unavailable'); }
    if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;
    $$('[data-theme-toggle]').forEach(button => button.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('tlp-theme', next); } catch { log('debug', 'theme-not-persisted'); }
    }));
    $$('[data-year]').forEach(node => node.textContent = new Date().getFullYear());
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-like]');
    if (button) toggleLike(button);
  });
  startTheme();
  bind3DInteractions();
  if (page === 'home') bindHeroBubbleJourney();
  if (page === 'admin') adminStart();
  else if (db) loadPublic();
  else if (page !== 'privacy') toast('خدمة المحتوى غير متاحة حالياً.', true);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(error => log('warn', 'service-worker-registration-failed', error.name));
})();
