// ---------- Smooth image loading ----------
// Photos stay invisible (with a blurred preview behind them) until they have
// fully arrived. The promise resolves once the photo is ready, or has failed.
function whenLoaded(img) {
    return new Promise(resolve => {
        const done = () => {
            if (img.naturalWidth) img.classList.add('loaded');
            resolve();
        };
        if (img.complete && img.currentSrc) done();
        else {
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
        }
    });
}

document.querySelectorAll('.photo img, .about-pic img').forEach(whenLoaded);

// ---------- Landing slideshow ----------
const slides = document.querySelectorAll('.slide');
const dots = document.querySelectorAll('.dot');
const SLIDE_DELAY = 5000; // 5 seconds
let current = 0;
let slideshowInterval = null;

function showSlide(index) {
    slides[current].classList.remove('active');
    dots[current].classList.remove('active');
    dots[current].removeAttribute('aria-current');

    current = index;

    slides[current].classList.add('active');
    dots[current].classList.add('active');
    dots[current].setAttribute('aria-current', 'true');
}

// Load the slides one after another, so on slow wifi the first one gets it all
const readySlides = new Set();

(async () => {
    for (const slide of slides) {
        const img = slide.querySelector('img');
        if (img.dataset.src) {
            img.srcset = img.dataset.srcset;
            img.src = img.dataset.src;
        }
        await whenLoaded(img);
        readySlides.add(slide);
    }
})();

function nextSlide() {
    const next = (current + 1) % slides.length;
    // Stay on this slide a bit longer if the next one is still downloading
    if (readySlides.has(slides[next])) showSlide(next);
}

function startSlideshow() {
    clearInterval(slideshowInterval);
    slideshowInterval = setInterval(nextSlide, SLIDE_DELAY);
}

dots.forEach(dot => {
    dot.addEventListener('click', () => {
        showSlide(parseInt(dot.dataset.slide, 10));
        startSlideshow(); // restart the timer after a manual change
    });
});

// Pause while the tab is hidden so slides don't pile up in the background
document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInterval(slideshowInterval);
    else startSlideshow();
});

dots[current].setAttribute('aria-current', 'true');
startSlideshow();

// ---------- Visit counter ----------
// Counts visits, where they came from, and which photos get opened.
// No cookies, names or IP addresses are saved. Seen in the dashboard on Marvin's PC.
const COUNTER_URL = 'https://ztxqvkfoprregibylqzn.supabase.co/rest/v1/rpc/track';
const COUNTER_KEY = 'sb_publishable_TonAG62jncBTkPM-Z7usXw_jMssLZk5'; // public on purpose, can only add visits

const SOURCES = [
    ['Instagram', /instagram/], ['Facebook', /facebook|fb\.com|messenger/], ['TikTok', /tiktok/],
    ['YouTube', /youtube|youtu\.be/], ['X', /^(www\.)?(x|twitter)\.com$|^t\.co$/], ['WhatsApp', /whatsapp/],
    ['Reddit', /reddit/], ['Google', /(^|\.)google\.|googlequicksearchbox/], ['Bing', /bing\.com/],
    ['DuckDuckGo', /duckduckgo/], ['GitHub', /github/]
];

// Browser storage can be blocked, in which case we simply carry on without it
function remember(store, key, value) {
    try {
        if (value !== undefined) window[store].setItem(key, value);
        return window[store].getItem(key);
    } catch {
        return null;
    }
}

const query = new URLSearchParams(location.search);
// Opening marvin.photos/?notme once on a device stops counting it
if (query.has('notme')) remember('localStorage', 'notme', '1');

const counting = /^(www\.)?marvin\.photos$/.test(location.hostname)
    && !remember('localStorage', 'notme')
    && !navigator.webdriver
    && !/bot|crawl|spider|preview|lighthouse/i.test(navigator.userAgent);

function record(details) {
    if (!counting) return;
    fetch(COUNTER_URL, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', apikey: COUNTER_KEY },
        body: JSON.stringify({ p_device: window.matchMedia('(pointer: coarse)').matches ? 'Phone' : 'Computer', ...details })
    }).catch(() => {}); // never let counting get in the way of the site
}

// Works out { source: 'Instagram', link: 'https://...' } from how someone got here
function whereFrom(params, referrer, userAgent) {
    const tag = params.get('from') || params.get('utm_source');
    let link = null;
    let source = 'Direct';
    try {
        const url = new URL(referrer);
        if (!/^(www\.)?marvin\.photos$/.test(url.hostname)) {
            link = url.origin === 'null' ? `${url.protocol}//${url.hostname}` : url.origin + url.pathname;
            const known = SOURCES.find(([, pattern]) => pattern.test(url.hostname));
            source = known ? known[0] : url.hostname.replace(/^www\./, '');
        }
    } catch { /* no referrer: typed in, a bookmark, or an app that hides it */ }
    if (source === 'Direct') {
        if (/Instagram/.test(userAgent)) source = 'Instagram';
        else if (/FBAN|FBAV/.test(userAgent)) source = 'Facebook';
        else if (/musical_ly|BytedanceWebview|TikTok/.test(userAgent)) source = 'TikTok';
    }
    if (tag) {
        const known = SOURCES.find(([name]) => name.toLowerCase() === tag.toLowerCase());
        source = known ? known[0] : tag;
    }
    return { source, link };
}

// One visit per tab, however many times it is refreshed
if (counting && !remember('sessionStorage', 'counted')) {
    remember('sessionStorage', 'counted', '1');
    const { source, link } = whereFrom(query, document.referrer, navigator.userAgent);
    record({ p_kind: 'visit', p_source: source, p_link: link });
}

// Tidy ?from=... out of the address bar so it isn't shared onwards
if (['from', 'notme', 'utm_source', 'utm_medium', 'utm_campaign'].some(name => query.has(name))) {
    history.replaceState(null, '', location.pathname + location.hash);
}

const openedPhotos = new Set();
function trackPhoto(photo) {
    const name = photo.dataset.full.match(/([\w-]+)-full\./)?.[1];
    if (!name || openedPhotos.has(name)) return;
    openedPhotos.add(name);
    record({ p_kind: 'photo', p_photo: name });
}

// ---------- Gallery scroll reveal ----------
const photos = Array.from(document.querySelectorAll('.photo'));
const revealItems = document.querySelectorAll('.photo, .about-pic');

if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('reveal');
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.1 });

    revealItems.forEach(item => observer.observe(item));
} else {
    revealItems.forEach(item => item.classList.add('reveal'));
}

// ---------- Fullscreen viewer ----------
const viewer = document.getElementById('viewer');
const viewerBg = viewer.querySelector('.viewer-bg');
const track = viewer.querySelector('.viewer-track');
const closeBtn = viewer.querySelector('.viewer-close');
const prevBtn = viewer.querySelector('.viewer-prev');
const nextBtn = viewer.querySelector('.viewer-next');
const pageParts = document.querySelectorAll('header, main, footer');
// Everything besides the photos that moves away when a photo opens
const surroundings = document.querySelectorAll('.navbar, .landing, .highlights h2, .about-pic, .about-text, footer');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)';
const SLIDE_GAP = 40; // space between photos while swiping

let state = 'closed'; // closed -> opening -> open -> closing -> closed
let index = 0;
let slots = [];       // [previous, current, next]
let openAnims = [];
let swipe = null;     // the swipe animation in progress, if any

const wrap = (i) => (i + photos.length) % photos.length;
const time = (ms) => (reducedMotion.matches ? 0 : ms);
const step = () => viewer.clientWidth + SLIDE_GAP;

// Size a photo to fit the screen, leaving room for the buttons
function sizeFrame(slot) {
    const { width, height } = photos[slot.index].querySelector('img').attributes;
    const w = Number(width.value);
    const h = Number(height.value);
    const phone = viewer.clientWidth <= 600;
    const maxW = viewer.clientWidth - (phone ? 0 : 200);
    const maxH = viewer.clientHeight - (phone ? 170 : 60);
    const scale = Math.min(maxW / w, maxH / h, 1);
    slot.frame.style.width = `${w * scale}px`;
    slot.frame.style.height = `${h * scale}px`;
}

function addImage(slot, src, alt) {
    const img = new Image();
    img.alt = alt;
    img.draggable = false;
    img.decoding = 'sync';
    img.src = src;
    if (img.complete && img.naturalWidth) img.classList.add('loaded');
    slot.frame.append(img);
    return img;
}

function makeSlot(photoIndex) {
    const photo = photos[photoIndex];
    const thumb = photo.querySelector('img');
    const el = document.createElement('div');
    const frame = document.createElement('div');
    el.className = 'viewer-slot';
    frame.className = 'viewer-frame blur-up';
    frame.style.setProperty('--blur', photo.style.getPropertyValue('--blur'));
    el.append(frame);
    track.append(el);

    const slot = { index: photoIndex, el, frame, full: null };
    sizeFrame(slot);

    // Start from the gallery version, which is usually downloaded already
    if (thumb.complete && thumb.naturalWidth) addImage(slot, thumb.currentSrc, '');
    else {
        thumb.loading = 'eager';
        whenLoaded(thumb).then(() => {
            if (!thumb.naturalWidth || slot.full?.classList.contains('loaded')) return;
            const img = addImage(slot, thumb.currentSrc, '');
            frame.prepend(img); // keep it underneath the full version
            slot.full?.classList.add('over');
            whenLoaded(img);
        });
    }
    return slot;
}

// Then fade in the full quality version once it has arrived
function loadFull(slot) {
    if (!slot.full) {
        const photo = photos[slot.index];
        slot.full = addImage(slot, photo.dataset.full, photo.querySelector('img').alt);
        if (slot.frame.querySelector('img.loaded:not(:last-child)')) slot.full.classList.add('over');
        slot.fullReady = whenLoaded(slot.full);
    }
    return slot.fullReady;
}

function placeSlots() {
    slots.forEach((slot, i) => {
        slot.el.style.transform = `translateX(${(i - 1) * step()}px)`;
        slot.el.setAttribute('aria-hidden', String(i !== 1));
    });
    // The photo on screen downloads first, its neighbours after
    const [prev, now, next] = slots;
    loadFull(now).then(() => {
        if (slots[1] !== now) return;
        loadFull(next);
        loadFull(prev);
    });
}

// ----- Opening and closing -----

// Transform that makes the big photo sit exactly on top of its gallery photo
function flyTransform(from, to) {
    return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
}

// Push everything else away from the chosen photo, fading out (or back in)
function scatter(chosen, backwards) {
    const c = chosen.getBoundingClientRect();
    return [...photos, ...surroundings].filter(el => el !== chosen).flatMap(el => {
        const r = el.getBoundingClientRect();
        if (r.bottom < -300 || r.top > window.innerHeight + 300) return [];
        const dx = r.left + r.width / 2 - (c.left + c.width / 2);
        const dy = r.top + r.height / 2 - (c.top + c.height / 2);
        const push = 220 / (Math.hypot(dx, dy) || 1);
        const frames = [
            { transform: 'none', opacity: 1 },
            { transform: `translate(${dx * push}px, ${dy * push}px) scale(0.85)`, opacity: 0 }
        ];
        return el.animate(backwards ? frames.reverse() : frames, {
            duration: time(backwards ? 450 : 500), easing: EASE, fill: 'both'
        });
    });
}

const finished = (anims) => Promise.all(anims.map(a => a.finished)).catch(() => {});

async function openViewer(i) {
    if (state !== 'closed') return;
    state = 'opening';
    index = i;
    const photo = photos[i];
    const from = photo.getBoundingClientRect();
    trackPhoto(photo);

    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    track.replaceChildren();
    slots = [wrap(i - 1), i, wrap(i + 1)].map(makeSlot);
    placeSlots();
    const { frame } = slots[1];
    const to = frame.getBoundingClientRect();

    openAnims = [
        frame.animate([{ transform: flyTransform(from, to) }, { transform: 'none' }],
            { duration: time(550), easing: EASE, fill: 'both' }),
        viewerBg.animate([{ opacity: 0 }, { opacity: 1 }],
            { duration: time(550), easing: 'ease-in', fill: 'both' }),
        ...scatter(photo, false)
    ];
    photo.style.visibility = 'hidden';
    closeBtn.focus({ preventScroll: true });
    pageParts.forEach(part => { part.inert = true; });

    await finished(openAnims);
    if (state !== 'opening') return;
    state = 'open';
    viewer.classList.add('controls-in');
}

async function closeViewer() {
    if (state !== 'open' && state !== 'opening') return;
    const wasOpening = state === 'opening';
    state = 'closing';
    viewer.classList.remove('controls-in');
    drag = null;
    if (swipe) swipe.commit();
    const photo = photos[index];
    let anims = openAnims;

    if (wasOpening) {
        // Closed halfway through opening: just play it backwards
        anims.forEach(a => a.reverse());
    } else {
        openAnims.forEach(a => a.cancel());
        photos.forEach(p => { p.style.visibility = ''; });

        // After swiping, the photo to return to may be further down the page
        let rect = photo.getBoundingClientRect();
        if (rect.top < 60 || rect.bottom > window.innerHeight) {
            photo.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
        photos.forEach(p => {
            p.style.transition = 'none';
            const r = p.getBoundingClientRect();
            if (r.top < window.innerHeight && !p.classList.contains('reveal')) {
                p.querySelector('img').style.transition = 'none';
                p.classList.add('reveal');
            }
        });
        rect = photo.getBoundingClientRect();
        const { frame } = slots[1];
        const here = frame.getBoundingClientRect();
        anims = [
            frame.animate([{ transform: 'none' }, { transform: flyTransform(rect, here) }],
                { duration: time(450), easing: EASE, fill: 'both' }),
            viewerBg.animate([{ opacity: 1 }, { opacity: 0 }],
                { duration: time(350), easing: 'ease-out', fill: 'both' }),
            ...scatter(photo, true)
        ];
        photo.style.visibility = 'hidden';
    }

    await finished(anims);
    photos.forEach(p => { p.style.visibility = ''; });
    viewer.hidden = true;
    anims.forEach(a => a.cancel());
    track.replaceChildren();
    slots = [];
    pageParts.forEach(part => { part.inert = false; });
    document.body.style.overflow = '';
    void photo.offsetWidth; // settle everything before switching transitions back on
    photos.forEach(p => {
        p.style.transition = '';
        p.querySelector('img').style.transition = '';
    });
    photo.focus({ preventScroll: true });
    state = 'closed';
}

// ----- Moving between photos -----

// Slide the row of photos to the next (1) or previous (-1) one, or back (0)
function slideTo(direction, fromX = 0) {
    if (state !== 'open') return;
    if (swipe) swipe.commit();

    const anim = track.animate(
        [{ transform: `translateX(${fromX}px)` }, { transform: `translateX(${-direction * step()}px)` }],
        { duration: time(380), easing: EASE, fill: 'both' }
    );
    track.style.transform = '';
    const current = {
        commit() {
            if (swipe !== current) return;
            swipe = null;
            if (direction) {
                index = wrap(index + direction);
                if (direction > 0) {
                    slots.shift().el.remove();
                    slots.push(makeSlot(wrap(index + 1)));
                } else {
                    slots.pop().el.remove();
                    slots.unshift(makeSlot(wrap(index - 1)));
                }
                placeSlots();
            }
            anim.cancel();
        }
    };
    swipe = current;
    anim.onfinish = current.commit;
}

// ----- Swiping: the photo follows your thumb (or the mouse) -----
let drag = null;
let justDragged = false;

viewer.addEventListener('pointerdown', (e) => {
    justDragged = false;
    if (!e.isPrimary) {
        // Second finger down: it's a pinch, not a swipe
        if (drag?.moving) slideTo(0, drag.x);
        drag = null;
        return;
    }
    const zoomed = window.visualViewport && window.visualViewport.scale > 1.01;
    if (state !== 'open' || zoomed || e.button !== 0 || e.target.closest('button')) return;
    drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: 0, moving: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0 };
});

viewer.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moving) {
        if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - drag.startY)) return;
        drag.moving = true;
        if (swipe) swipe.commit();
        viewer.setPointerCapture(e.pointerId);
    }
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) drag.speed = 0.6 * ((e.clientX - drag.lastX) / dt) + 0.4 * drag.speed;
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    drag.x = dx;
    track.style.transform = `translateX(${dx}px)`;
});

function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { moving, x, speed, lastT } = drag;
    drag = null;
    if (!moving) return;
    justDragged = true;
    // Change photo after a quick flick, or after dragging far enough
    const flick = e.timeStamp - lastT < 80 && Math.abs(speed) > 0.35 && Math.sign(speed) === Math.sign(x);
    const far = Math.abs(x) > viewer.clientWidth * 0.25;
    slideTo(e.type === 'pointerup' && (flick || far) ? -Math.sign(x) : 0, x);
}
viewer.addEventListener('pointerup', endDrag);
viewer.addEventListener('pointercancel', endDrag);

// ----- Buttons, keyboard, resizing -----
photos.forEach((photo, i) => photo.addEventListener('click', () => openViewer(i)));
closeBtn.addEventListener('click', closeViewer);
prevBtn.addEventListener('click', () => slideTo(-1));
nextBtn.addEventListener('click', () => slideTo(1));

// Click beside the photo to close (but not when letting go after a swipe)
viewer.addEventListener('click', (e) => {
    if (!justDragged && !e.target.closest('button, .viewer-frame')) closeViewer();
});

document.addEventListener('keydown', (e) => {
    if (state === 'closed') return;
    if (e.key === 'ArrowRight') slideTo(1);
    else if (e.key === 'ArrowLeft') slideTo(-1);
    else if (e.key === 'Escape') closeViewer();
});

window.addEventListener('resize', () => {
    if (state === 'closed') return;
    slots.forEach(sizeFrame);
    placeSlots();
});
