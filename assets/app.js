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
  const VISITOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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
      if (!VISITOR_UUID.test(visitorKey || '')) {
        visitorKey = makeUuid();
        localStorage.setItem('tlp-visitor-v1', visitorKey);
      }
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
  const formatFileSize = value => {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes < 1024) return `${bytes} بايت`;
    if (bytes < 1024 * 1024) return `${new Intl.NumberFormat('ar-DZ', { maximumFractionDigits:1 }).format(bytes / 1024)} كيلوبايت`;
    return `${new Intl.NumberFormat('ar-DZ', { maximumFractionDigits:1 }).format(bytes / (1024 * 1024))} ميغابايت`;
  };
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
    const { data, error } = await db.from('creator_items').select('id,slug,kind,title,summary,body,media_path,external_url,is_featured,created_at,creator_attachments(id,original_name,mime_type,byte_size,created_at)').eq('is_published', true).order('is_featured', { ascending:false }).order('sort_order').order('created_at', { ascending:false });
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

  const ARTICLE_COVERS = Object.freeze({
    'from-idea-to-homepage':['idea-cover.jpg','https://www.pexels.com/photo/white-printer-paper-196645/','مخطط واجهة موقع مرسوم على دفتر بجانب قلم'],
    'calm-interface-colors-spacing':['colors-cover.jpg','https://www.pexels.com/photo/pantone-color-swatches-on-designer-s-desk-37663439/','مصمم يختار ألوان الواجهة من عينات لونية'],
    'design-to-working-website':['website-cover.jpg','https://www.pexels.com/photo/modern-workspace-with-laptop-and-coding-screen-34804019/','حاسوب محمول يعرض بيئة برمجية على مكتب عمل'],
    'ai-news-december-2026':['news-cover.jpg','https://www.pexels.com/photo/a-team-looking-at-a-laptop-and-collaborating-7643742/','فريق يتعاون حول حاسوب في مساحة عمل حديثة']
  });
  function articleCover(item) {
    const cover = ARTICLE_COVERS[item.slug];
    if (!cover) return null;
    return { url:new URL(`assets/article-covers/${encodeURIComponent(cover[0])}`, location.href).href, source:cover[1], alt:cover[2] };
  }
  function coverMarkup(item) {
    const photo = articleCover(item);
    const url = photo?.url || mediaUrl(item.media_path);
    if (url && /\.(mp4|webm)(\?|$)/i.test(url)) return `<video src="${escapeHtml(url)}" muted playsinline preload="metadata"></video>`;
    if (url) return `<img src="${escapeHtml(url)}" alt="${escapeHtml(photo?.alt || '')}" loading="lazy">`;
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
  const ARTICLE_PHOTOS = Object.freeze({
    'idea-overview':['idea-overview.jpg','https://www.pexels.com/photo/people-sitting-at-desk-working-on-laptop-in-team-6322370/'],
    'idea-goal':['idea-goal.jpg','https://www.pexels.com/photo/close-up-photography-of-black-pen-1029577/'],
    'idea-visitor':['idea-visitor.jpg','https://www.pexels.com/photo/concentrated-multiethnic-group-working-on-laptop-in-office-3866621/'],
    'idea-content':['idea-content.jpg','https://www.pexels.com/photo/white-printer-paper-196645/'],
    'idea-wireframe':['idea-wireframe.jpg','https://www.pexels.com/photo/white-printer-paper-196645/'],
    'idea-review':['idea-review.jpg','https://www.pexels.com/photo/icons-with-smartphone-near-monitor-and-credit-card-6289025/'],
    'color-overview':['color-overview.jpg','https://www.pexels.com/photo/pantone-color-swatches-on-designer-s-desk-37663439/'],
    'color-palette':['color-palette.jpg','https://www.pexels.com/photo/color-swatches-and-product-samples-on-a-table-6583358/'],
    'color-contrast':['color-contrast.jpg','https://www.pexels.com/photo/close-up-photo-of-color-palette-5582595/'],
    'color-spacing':['color-spacing.jpg','https://www.pexels.com/photo/interior-designer-looking-at-color-pallete-5292199/'],
    'color-mobile':['color-mobile.jpg','https://www.pexels.com/photo/modern-workspace-with-laptop-and-smartphone-34088260/'],
    'color-review':['color-review.jpg','https://www.pexels.com/photo/pantone-color-swatches-on-designer-s-desk-37663439/'],
    'code-overview':['code-overview.jpg','https://www.pexels.com/photo/modern-workspace-with-laptop-and-coding-screen-34804019/'],
    'code-components':['code-components.jpg','https://www.pexels.com/photo/workplace-with-modern-laptop-with-program-code-on-screen-3888151/'],
    'code-html':['code-html.jpg','https://www.pexels.com/photo/modern-laptop-displaying-code-in-cozy-workspace-34803986/'],
    'code-responsive':['code-responsive.jpg','https://www.pexels.com/photo/laptops-and-tablet-on-table-20123611/'],
    'code-interaction':['code-interaction.jpg','https://www.pexels.com/photo/close-up-of-computer-screen-with-code-displayed-34803966/'],
    'code-test':['code-test.jpg','https://www.pexels.com/photo/silver-laptop-computer-beside-white-smartphone-on-brown-wooden-table-69432/'],
    'code-workflow':['code-workflow.jpg','https://www.pexels.com/photo/workplace-with-modern-laptop-with-program-code-on-screen-3888151/'],
    'news-overview':['news-overview.jpg','https://www.pexels.com/photo/coworkers-in-front-of-a-laptop-7691727/'],
    'news-workspace-agent':['news-workspace-agent.jpg','https://www.pexels.com/photo/a-team-looking-at-a-laptop-and-collaborating-7643742/'],
    'news-persistent-model':['news-persistent-model.jpg','https://www.pexels.com/photo/scientist-in-a-lab-coat-working-on-a-computer-9574515/'],
    'news-cryptography':['news-cryptography.jpg','https://www.pexels.com/photo/people-using-computers-5380597/'],
    'news-risk-assessment':['news-risk-assessment.jpg','https://www.pexels.com/photo/close-up-view-of-system-hacking-5380792/']
  });
  function renderArticleIllustration(key) {
    const info = ARTICLE_VISUALS[key];
    const photo = ARTICLE_PHOTOS[key];
    if (!info || !photo) return '';
    const imageUrl = new URL(`assets/article-photos/${encodeURIComponent(photo[0])}`, location.href).href;
    return `<figure class="article-illustration"><img class="article-illustration-photo" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(info[0])}" loading="lazy" decoding="async"><figcaption>${escapeHtml(info[0])}<a class="photo-credit" href="${escapeHtml(photo[1])}" target="_blank" rel="noopener noreferrer">صورة فوتوغرافية · Pexels</a></figcaption></figure>`;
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

  function renderAttachmentDownloads(item) {
    const attachments = Array.isArray(item.creator_attachments) ? item.creator_attachments : [];
    if (!attachments.length) return '';
    return `<section class="attachment-downloads" aria-labelledby="attachment-download-heading"><h2 id="attachment-download-heading">ملفات مرفقة</h2><p class="attachment-gate-note">للتنزيل، اضغط إعجاباً واكتب تعليقاً واحداً على هذا المنشور أولاً.</p><ul>${attachments.map(file => `<li><span class="attachment-file-info"><b>${escapeHtml(file.original_name)}</b><small>${formatFileSize(file.byte_size)} · ${escapeHtml(file.mime_type || 'ملف')}</small></span><button class="button button-secondary" type="button" data-download-attachment="${escapeHtml(file.id)}" data-item-id="${escapeHtml(item.id)}">تنزيل</button></li>`).join('')}</ul></section>`;
  }
  function renderItem(item) {
    const root = $('#item-content');
    if (!root) return;
    const kind = item.kind === 'work' ? 'عمل إبداعي' : 'فكرة وملاحظة';
    const photo = articleCover(item);
    const url = photo?.url || mediaUrl(item.media_path);
    const media = url ? (/\.(mp4|webm)(\?|$)/i.test(url) ? `<video controls playsinline preload="metadata" src="${escapeHtml(url)}"></video>` : `<img src="${escapeHtml(url)}" alt="${escapeHtml(photo?.alt || item.title)}">${photo ? `<p class="cover-photo-credit">الصورة: <a href="${escapeHtml(photo.source)}" target="_blank" rel="noopener noreferrer">Pexels</a></p>` : ''}`) : '';
    const external = safeUrl(item.external_url || '');
    root.innerHTML = `<p class="eyebrow">${kind} · ${formatDate(item.created_at)}</p><h1>${escapeHtml(item.title)}</h1><p class="item-summary">${escapeHtml(item.summary)}</p>${media ? `<div class="item-media">${media}</div>` : ''}<div class="item-body">${renderArticleBody(item.body)}</div>${renderAttachmentDownloads(item)}${external ? `<p><a class="button button-secondary" href="${escapeHtml(external)}" target="_blank" rel="noopener noreferrer">زيارة رابط العمل</a></p>` : ''}`;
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
        const failure = await response.json().catch(() => ({}));
        const code = typeof failure?.error === 'string' ? failure.error : '';
        log('warn', 'comment-submit-failed', `${response.status}:${code || 'unknown'}`);
        const message = response.status === 429 || code === 'rate_limited'
          ? 'انتظر قليلاً قبل إرسال تعليق آخر.'
          : code === 'invalid_comment'
            ? 'تحقق من بيانات التعليق ثم أعد المحاولة.'
            : code === 'comment_rejected'
              ? 'تعذّر قبول التعليق على هذا المحتوى؛ حدّث الصفحة وحاول مجدداً.'
              : code === 'unauthorized'
                ? 'خدمة التعليقات غير مهيأة بشكل صحيح؛ أبلغ مالك الموقع.'
                : response.status >= 500
                  ? 'خدمة التعليقات تواجه مشكلة مؤقتة؛ حاول لاحقاً.'
                  : 'لم يُرسل التعليق؛ أعد المحاولة بعد قليل.';
        toast(message, true);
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
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const { data, error } = await db.rpc('creator_toggle_like', { p_item_id:id, p_visitor_key:getVisitorKey() });
      if (error) { log('warn', 'like-submit-failed', error.code); toast('تعذّر تسجيل الإعجاب حالياً.', true); return; }
      const result = Array.isArray(data) ? data[0] : data;
      if (!result) { toast('تعذّر تحديث الإعجاب.', true); return; }
      if (result.liked) likedItems.add(id); else likedItems.delete(id);
      saveLikedItems();
      likeCounts.set(id, Number(result.likes_count));
      $$('[data-like]').filter(node => node.dataset.like === id).forEach(node => setLikeButton(node, id, Number(result.likes_count)));
    } catch (error) {
      log('warn', 'like-submit-request-failed', error.code || error.name);
      toast('تعذّر الاتصال لتسجيل الإعجاب؛ أعد المحاولة.', true);
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy');
    }
  }

  async function downloadAttachment(button) {
    const attachmentId = button.dataset.downloadAttachment;
    const itemId = button.dataset.itemId;
    if (!attachmentId || !itemId || button.disabled) return;
    const originalLabel = button.textContent;
    button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = 'جارٍ التحقق…';
    try {
      const { data, error } = await db.functions.invoke('creator-download', {
        body: { item_id:itemId, attachment_id:attachmentId, visitor_key:getVisitorKey() }
      });
      let reason = data?.error || '';
      if (error) {
        try {
          const response = error.context;
          const payload = response?.clone ? await response.clone().json() : null;
          reason = payload?.error || reason;
        } catch {}
        if (reason === 'like_and_comment_required') {
          toast('قبل التنزيل، اضغط إعجاباً واكتب تعليقاً واحداً على هذا المنشور.', true); return;
        }
        log('warn', 'attachment-download-request-failed', error.name || error.message);
        toast('تعذّر تجهيز التنزيل؛ أعد المحاولة.', true); return;
      }
      if (reason === 'like_and_comment_required') {
        toast('قبل التنزيل، اضغط إعجاباً واكتب تعليقاً واحداً على هذا المنشور.', true); return;
      }
      const downloadUrl = new URL(data?.download_url || '');
      if (downloadUrl.origin !== new URL(CONFIG.url).origin) throw new Error('unexpected_download_origin');
      window.location.assign(downloadUrl.href);
    } catch (error) {
      log('warn', 'attachment-download-failed', error.name || error.message);
      toast('تعذّر تجهيز الملف للتنزيل؛ حاول بعد تسجيل الإعجاب وكتابة تعليق.', true);
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = originalLabel;
    }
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
      loginError.textContent = '';
      try {
        const { data: isAdmin, error: authorizationError } = await db.rpc('is_admin');
        if (authorizationError) throw authorizationError;
        if (isAdmin !== true) {
          log('warn', 'admin-authorization-failed', 'not_admin');
          await db.auth.signOut(); loginError.textContent = 'هذا الحساب غير مخوّل لإدارة الموقع.'; return;
        }
        login.classList.add('hidden'); panel.classList.remove('hidden'); $('#admin-account').classList.remove('hidden');
        observeDashboardSections();
        await Promise.all([loadAdminProfile(), loadAdminItems()]);
        await loadAdminComments();
      } catch (error) {
        log('error', 'admin-panel-load-failed', error.code || error.name);
        loginError.textContent = 'تعذّر تحميل لوحة الإدارة؛ تحقق من الاتصال ثم أعد المحاولة.';
      }
    };
    try {
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      await showPanel(data.session);
    } catch (error) {
      log('error', 'admin-session-load-failed', error.code || error.name);
      loginError.textContent = 'تعذّر الاتصال بخدمة الدخول؛ حدّث الصفحة وحاول مجدداً.';
    }
    $('#login-form').addEventListener('submit', async event => {
      event.preventDefault(); loginError.textContent = '';
      const button = $('button[type="submit"]', event.currentTarget); button.disabled = true;
      const originalLabel = button.textContent; button.setAttribute('aria-busy', 'true'); button.textContent = 'جارٍ التحقق…';
      const values = new FormData(event.currentTarget);
      try {
        const { data:result, error } = await db.auth.signInWithPassword({ email:String(values.get('email')).trim(), password:String(values.get('password')) });
        if (error) { log('warn', 'admin-login-failed', error.code); loginError.textContent = 'تعذّر تسجيل الدخول؛ تحقق من بيانات المالك.'; return; }
        await showPanel(result.session);
      } catch (error) {
        log('error', 'admin-login-request-failed', error.code || error.name);
        loginError.textContent = 'تعذّر الاتصال بخدمة الدخول؛ أعد المحاولة بعد قليل.';
      } finally {
        button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = originalLabel;
      }
    });
    db.auth.onAuthStateChange((_event, session) => { if (!session) queueMicrotask(() => showPanel(null)); });
    $('#logout-button').addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try {
        const { error } = await db.auth.signOut();
        if (error) throw error;
        await showPanel(null); toast('تم تسجيل الخروج.');
      } catch (error) {
        log('error', 'admin-logout-failed', error.code || error.name);
        toast('تعذّر تسجيل الخروج؛ أعد المحاولة.', true);
      } finally { button.disabled = false; }
    });
    $('#item-form').addEventListener('submit', saveItem);
    $('#profile-form').addEventListener('submit', saveProfile);
    $('#reset-item').addEventListener('click', resetItemForm);
    $('#admin-items').addEventListener('click', handleItemAction);
    $('#admin-comments').addEventListener('click', handleCommentAction);
  }
  async function loadAdminProfile() {
    try {
      const { data, error } = await db.from('creator_profile').select('*').eq('id', 1).single();
      if (error) { log('error', 'admin-profile-load-failed', error.code); toast('تعذّر تحميل الملف التعريفي.', true); return; }
      setForm($('#profile-form'), { ...data, social_links:socialText(data.social_links) });
      const ownerName = String(data.display_name || 'LUNA').trim();
      $('#admin-owner-name').textContent = ownerName;
      $('#admin-owner-avatar').textContent = ownerName.charAt(0) || 'ل';
    } catch (error) {
      log('error', 'admin-profile-load-request-failed', error.code || error.name);
      toast('تعذّر الاتصال لتحميل الملف التعريفي.', true);
    }
  }
  async function saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget; const values = new FormData(form);
    const button = $('button[type="submit"]', form);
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
    const originalLabel = button.textContent;
    button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = 'جارٍ الحفظ…';
    try {
      const { error } = await db.from('creator_profile').upsert(payload);
      if (error) { log('error', 'admin-profile-save-failed', error.code); toast('تعذّر حفظ الملف التعريفي؛ أعد المحاولة.', true); return; }
      $('#admin-owner-name').textContent = payload.display_name;
      $('#admin-owner-avatar').textContent = payload.display_name.charAt(0) || 'ل';
      toast('تم حفظ الملف التعريفي.');
    } catch (error) {
      log('error', 'admin-profile-save-request-failed', error.code || error.name);
      toast('تعذّر الاتصال أثناء حفظ الملف التعريفي؛ أعد المحاولة.', true);
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = originalLabel;
    }
  }
  function resetItemForm() {
    const form = $('#item-form'); form.reset(); form.elements.namedItem('id').value = '';
    $('#editor-title').textContent = 'إضافة عمل أو منشور';
  }
  async function saveItem(event) {
    event.preventDefault();
    const form = event.currentTarget; const values = new FormData(form); const button = $('button[type="submit"]', form);
    const old = items.find(item => item.id === values.get('id'));
    const files = values.getAll('attachments').filter(file => file instanceof File && file.size > 0);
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
    if (files.length > 10) { toast('يمكن إرفاق عشرة ملفات كحد أقصى في كل مرة.', true); return; }
    if (files.some(file => file.size > 50 * 1024 * 1024)) { toast('يجب ألا يتجاوز حجم الملف الواحد 50 ميغابايت.', true); return; }
    const originalLabel = button.textContent;
    button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = 'جارٍ حفظ المحتوى…';
    let uploadedCoverPath = '';
    let coverCommitted = false;
    let uploadedAttachments = [];
    let attachmentsCommitted = false;
    try {
      const cover = values.get('media');
      if (cover instanceof File && cover.size) {
        const allowed = ['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm'];
        if (!allowed.includes(cover.type) || cover.size > 20 * 1024 * 1024) {
          toast('اختر غلافاً بصيغة صورة أو فيديو مدعومة وبحجم لا يتجاوز 20 ميغابايت.', true); return;
        }
        const extension = cover.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
        uploadedCoverPath = `${crypto.randomUUID()}.${extension}`;
        const { error:coverError } = await db.storage.from(CONFIG.bucket).upload(uploadedCoverPath, cover, { contentType:cover.type, upsert:false });
        if (coverError) {
          log('error', 'media-upload-failed', coverError.name || coverError.statusCode);
          toast('تعذّر رفع الغلاف؛ تحقق من الاتصال ثم أعد المحاولة.', true); return;
        }
        payload.media_path = uploadedCoverPath;
      } else if (old) payload.media_path = old.media_path;

      for (let index = 0; index < files.length; index++) {
        const file = files[index];
        const extension = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'bin';
        const storagePath = `${crypto.randomUUID()}.${extension}`;
        button.textContent = `رفع المرفقات ${index + 1}/${files.length}…`;
        const { error:attachmentUploadError } = await db.storage.from('creator-attachments').upload(storagePath, file, {
          contentType:file.type || 'application/octet-stream', upsert:false
        });
        if (attachmentUploadError) {
          log('error', 'attachment-upload-failed', attachmentUploadError.name || attachmentUploadError.statusCode);
          toast('تعذّر رفع أحد الملفات؛ لم تُحفظ المرفقات. تحقق من الاتصال والحجم.', true); return;
        }
        uploadedAttachments.push({
          storage_path:storagePath,
          original_name:file.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(0, 255) || 'download',
          mime_type:(file.type || 'application/octet-stream').slice(0, 255),
          byte_size:file.size
        });
      }

      button.textContent = 'جارٍ حفظ المحتوى…';
      const query = old ? db.from('creator_items').update(payload).eq('id', old.id).select().single() : db.from('creator_items').insert(payload).select().single();
      const { data, error } = await query;
      if (error) {
        log('error', 'admin-item-save-failed', error.code);
        toast(error.code === '23505' ? 'هذا الرابط المختصر مستخدم؛ اختر رابطاً آخر.' : 'تعذّر حفظ المحتوى؛ أعد المحاولة.', true);
        return;
      }
      coverCommitted = Boolean(uploadedCoverPath);
      if (old?.media_path && uploadedCoverPath) {
        db.storage.from(CONFIG.bucket).remove([old.media_path]).then(({ error:cleanupError }) => {
          if (cleanupError) log('warn', 'old-media-cleanup-failed', cleanupError.name || cleanupError.statusCode);
        }).catch(cleanupError => log('warn', 'old-media-cleanup-failed', cleanupError.name));
      }

      if (uploadedAttachments.length) {
        const attachmentRows = uploadedAttachments.map(file => ({ item_id:data.id, ...file }));
        const { error:attachmentInsertError } = await db.from('creator_attachments').insert(attachmentRows);
        if (attachmentInsertError) {
          log('error', 'attachment-metadata-save-failed', attachmentInsertError.code);
          if (!old) form.elements.namedItem('id').value = data.id;
          await loadAdminItems();
          toast('تم حفظ المحتوى، لكن تعذّر ربط الملفات به. أعد فتح العمل وحاول إرفاقها مجدداً.', true);
          return;
        }
        attachmentsCommitted = true;
      }
      uploadedAttachments = [];
      log('info', 'content-saved', data.id);
      toast('تم حفظ المحتوى ومرفقاته.'); resetItemForm(); await loadAdminItems();
    } catch (error) {
      log('error', 'admin-item-save-request-failed', error.code || error.name);
      toast('تعذّر الاتصال أثناء حفظ المحتوى؛ أعد المحاولة.', true);
    } finally {
      if (uploadedCoverPath && !coverCommitted) {
        db.storage.from(CONFIG.bucket).remove([uploadedCoverPath]).then(({ error:cleanupError }) => {
          if (cleanupError) log('warn', 'media-upload-cleanup-failed', cleanupError.name || cleanupError.statusCode);
        }).catch(cleanupError => log('warn', 'media-upload-cleanup-failed', cleanupError.name));
      }
      if (uploadedAttachments.length && !attachmentsCommitted) {
        const paths = uploadedAttachments.map(file => file.storage_path);
        db.storage.from('creator-attachments').remove(paths).then(({ error:cleanupError }) => {
          if (cleanupError) log('warn', 'attachment-upload-cleanup-failed', cleanupError.name || cleanupError.statusCode);
        }).catch(cleanupError => log('warn', 'attachment-upload-cleanup-failed', cleanupError.name));
      }
      button.disabled = false; button.removeAttribute('aria-busy'); button.textContent = originalLabel;
    }
  }
  async function loadAdminItems() {
    try {
      const { data, error } = await db.from('creator_items').select('*,creator_attachments(*)').order('created_at', { ascending:false });
      if (error) { log('error', 'admin-items-load-failed', error.code); toast('تعذّر تحميل مكتبة المحتوى.', true); return; }
      items = data || [];
      $('#admin-items').innerHTML = items.length ? items.map(item => `<div class="admin-row" data-3d data-3d-strength="0.45"><div class="admin-item-copy"><p><strong>${escapeHtml(item.title)}</strong><small>${item.kind === 'work' ? 'عمل إبداعي' : 'فكرة أو منشور'}<span class="status-pill ${item.is_published ? 'live' : ''}">${item.is_published ? 'منشور' : 'مسودة'}</span></small></p>${(item.creator_attachments || []).length ? `<ul class="admin-attachment-list">${item.creator_attachments.map(file => `<li><span>${escapeHtml(file.original_name)} · ${formatFileSize(file.byte_size)}</span><button type="button" class="danger" data-delete-attachment="${escapeHtml(file.id)}">إزالة الملف</button></li>`).join('')}</ul>` : ''}</div><div class="admin-actions"><button type="button" data-edit-item="${item.id}">تعديل</button><button type="button" class="danger" data-delete-item="${item.id}">حذف</button></div></div>`).join('') : '<p class="empty-state">أضف أول عمل أو منشور من النموذج أعلاه.</p>';
    } catch (error) {
      log('error', 'admin-items-load-request-failed', error.code || error.name);
      toast('تعذّر الاتصال لتحميل مكتبة المحتوى.', true);
    }
  }
  async function handleItemAction(event) {
    const removeAttachment = event.target.closest('[data-delete-attachment]');
    if (removeAttachment) {
      if (removeAttachment.disabled || !confirm('إزالة هذا الملف المرفق؟')) return;
      const attachment = items.flatMap(item => item.creator_attachments || []).find(file => file.id === removeAttachment.dataset.deleteAttachment);
      if (!attachment) return;
      removeAttachment.disabled = true;
      try {
        const { error } = await db.from('creator_attachments').delete().eq('id', attachment.id);
        if (error) { log('error', 'admin-attachment-delete-failed', error.code); toast('تعذّر إزالة الملف؛ أعد المحاولة.', true); return; }
        db.storage.from('creator-attachments').remove([attachment.storage_path]).then(({ error:cleanupError }) => {
          if (cleanupError) log('warn', 'attachment-object-cleanup-failed', cleanupError.name || cleanupError.statusCode);
        }).catch(cleanupError => log('warn', 'attachment-object-cleanup-failed', cleanupError.name));
        toast('تمت إزالة الملف المرفق.'); await loadAdminItems();
      } catch (error) {
        log('error', 'admin-attachment-delete-request-failed', error.code || error.name);
        toast('تعذّر الاتصال لإزالة الملف؛ أعد المحاولة.', true);
      } finally { removeAttachment.disabled = false; }
      return;
    }
    const edit = event.target.closest('[data-edit-item]');
    if (edit) {
      const item = items.find(entry => entry.id === edit.dataset.editItem); if (!item) return;
      setForm($('#item-form'), item); $('#editor-title').textContent = 'تعديل المحتوى'; $('#item-form').scrollIntoView({ behavior:'smooth', block:'start' }); return;
    }
    const remove = event.target.closest('[data-delete-item]');
    if (remove) {
      const item = items.find(entry => entry.id === remove.dataset.deleteItem); if (!item || remove.disabled || !confirm(`حذف «${item.title}»؟`)) return;
      remove.disabled = true; remove.setAttribute('aria-busy', 'true');
      try {
        const { error } = await db.from('creator_items').delete().eq('id', item.id);
        if (error) { log('error', 'admin-item-delete-failed', error.code); toast('تعذّر حذف المحتوى؛ أعد المحاولة.', true); return; }
        if (item.media_path) {
          db.storage.from(CONFIG.bucket).remove([item.media_path]).then(({ error:cleanupError }) => {
            if (cleanupError) log('warn', 'deleted-media-cleanup-failed', cleanupError.name || cleanupError.statusCode);
          }).catch(cleanupError => log('warn', 'deleted-media-cleanup-failed', cleanupError.name));
        }
        const attachmentPaths = (item.creator_attachments || []).map(file => file.storage_path);
        if (attachmentPaths.length) {
          db.storage.from('creator-attachments').remove(attachmentPaths).then(({ error:cleanupError }) => {
            if (cleanupError) log('warn', 'deleted-attachments-cleanup-failed', cleanupError.name || cleanupError.statusCode);
          }).catch(cleanupError => log('warn', 'deleted-attachments-cleanup-failed', cleanupError.name));
        }
        toast('تم حذف المحتوى.'); await Promise.all([loadAdminItems(), loadAdminComments()]);
      } catch (error) {
        log('error', 'admin-item-delete-request-failed', error.code || error.name);
        toast('تعذّر الاتصال أثناء حذف المحتوى؛ أعد المحاولة.', true);
      } finally {
        remove.disabled = false; remove.removeAttribute('aria-busy');
      }
    }
  }
  async function loadAdminComments() {
    try {
      const { data, error } = await db.from('creator_comments').select('id,item_id,author_name,body,created_at').order('created_at', { ascending:false }).limit(100);
      if (error) { log('error', 'admin-comments-load-failed', error.code); toast('تعذّر تحميل التعليقات.', true); return; }
      const comments = data || [];
      const titles = new Map(items.map(item => [item.id, item.title]));
      $('#admin-comments').innerHTML = comments.length ? comments.map(comment => `<div class="admin-row" data-3d data-3d-strength="0.45"><p class="admin-comment"><strong>${escapeHtml(comment.author_name || 'زائر')}</strong><small>${escapeHtml(titles.get(comment.item_id) || 'محتوى محذوف')} · ${formatDate(comment.created_at)}</small>${escapeHtml(comment.body)}</p><div class="admin-actions"><button class="danger" type="button" data-delete-comment="${comment.id}">حذف التعليق</button></div></div>`).join('') : '<p class="empty-state">لا توجد تعليقات حتى الآن.</p>';
    } catch (error) {
      log('error', 'admin-comments-load-request-failed', error.code || error.name);
      toast('تعذّر الاتصال لتحميل التعليقات.', true);
    }
  }
  async function handleCommentAction(event) {
    const button = event.target.closest('[data-delete-comment]'); if (!button || button.disabled || !confirm('حذف هذا التعليق؟')) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const { error } = await db.from('creator_comments').delete().eq('id', button.dataset.deleteComment);
      if (error) { log('error', 'admin-comment-delete-failed', error.code); toast('تعذّر حذف التعليق؛ أعد المحاولة.', true); return; }
      toast('تم حذف التعليق.'); await loadAdminComments();
    } catch (error) {
      log('error', 'admin-comment-delete-request-failed', error.code || error.name);
      toast('تعذّر الاتصال أثناء حذف التعليق؛ أعد المحاولة.', true);
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy');
    }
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
    const download = event.target.closest('[data-download-attachment]');
    if (download) downloadAttachment(download);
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
