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

function nextSlide() {
    showSlide((current + 1) % slides.length);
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

// ---------- Gallery scroll reveal ----------
const galleryImgs = Array.from(document.querySelectorAll('.gallery img'));

if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('reveal');
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.1 });

    galleryImgs.forEach(img => observer.observe(img));
} else {
    galleryImgs.forEach(img => img.classList.add('reveal'));
}

// ---------- Fullscreen viewer ----------
const viewer = document.getElementById('fullscreen-viewer');
const viewerImg = document.getElementById('viewer-img');
const closeBtn = document.getElementById('close-viewer');
const prevBtn = document.getElementById('viewer-prev');
const nextBtn = document.getElementById('viewer-next');

let currentIndex = 0;
let lastFocused = null;

function showImage(index) {
    currentIndex = (index + galleryImgs.length) % galleryImgs.length;
    const img = galleryImgs[currentIndex];
    viewerImg.src = img.src;
    viewerImg.alt = img.alt;
}

function openViewer(index) {
    lastFocused = document.activeElement;
    showImage(index);
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn.focus();
}

function closeViewer() {
    viewer.hidden = true;
    document.body.style.overflow = '';
    if (lastFocused) lastFocused.focus();
}

galleryImgs.forEach((img, index) => {
    // Make photos reachable and openable from the keyboard
    img.tabIndex = 0;
    img.setAttribute('role', 'button');

    img.addEventListener('click', () => openViewer(index));
    img.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openViewer(index);
        }
    });
});

closeBtn.addEventListener('click', closeViewer);
prevBtn.addEventListener('click', () => showImage(currentIndex - 1));
nextBtn.addEventListener('click', () => showImage(currentIndex + 1));

// Close on background click
viewer.addEventListener('click', (e) => {
    if (e.target === viewer) closeViewer();
});

// Keyboard controls
document.addEventListener('keydown', (e) => {
    if (viewer.hidden) return;
    if (e.key === 'ArrowRight') showImage(currentIndex + 1);
    else if (e.key === 'ArrowLeft') showImage(currentIndex - 1);
    else if (e.key === 'Escape') closeViewer();
    else if (e.key === 'Tab') {
        // Keep focus inside the viewer
        const focusables = [closeBtn, prevBtn, nextBtn];
        const i = focusables.indexOf(document.activeElement);
        const next = e.shiftKey
            ? (i <= 0 ? focusables.length - 1 : i - 1)
            : (i + 1) % focusables.length;
        e.preventDefault();
        focusables[next].focus();
    }
});

// Swipe left/right on touch screens
let touchStartX = null;
viewer.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0].clientX;
}, { passive: true });
viewer.addEventListener('touchend', (e) => {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 50) showImage(currentIndex + (dx < 0 ? 1 : -1));
    touchStartX = null;
});
