// Touch-swipeable, auto-playing food carousel with pause on hover, arrows, and dots.
function createFoodCarousel(slides) {
  const wrap = document.createElement('div');
  wrap.className = 'carousel';

  const track = document.createElement('div');
  track.className = 'carousel-track';

  const dotsWrap = document.createElement('div');
  dotsWrap.className = 'carousel-dots';

  let index = 0;
  let timer = null;
  let startX = 0;

  slides.forEach((s, i) => {
    const slide = document.createElement('div');
    slide.className = 'carousel-slide';

    const img = document.createElement('img');
    img.src = s.src;
    img.alt = s.alt;
    img.loading = i === 0 ? 'eager' : 'lazy';

    const cap = document.createElement('div');
    cap.className = 'carousel-caption';
    const h3 = document.createElement('h3');
    h3.textContent = s.title;
    const p = document.createElement('p');
    p.textContent = s.caption;
    cap.append(h3, p);

    slide.append(img, cap);
    track.append(slide);

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'carousel-dot' + (i === 0 ? ' active' : '');
    dot.setAttribute('aria-label', 'Go to slide ' + (i + 1));
    dot.addEventListener('click', () => go(i));
    dotsWrap.append(dot);
  });

  function go(next) {
    index = (next + slides.length) % slides.length;
    track.style.transform = `translateX(-${index * 100}%)`;
    dotsWrap.querySelectorAll('.carousel-dot').forEach((d, i) => {
      d.classList.toggle('active', i === index);
    });
  }

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'carousel-btn prev';
  prev.setAttribute('aria-label', 'Previous slide');
  prev.textContent = '‹';
  prev.addEventListener('click', () => go(index - 1));

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'carousel-btn next';
  next.setAttribute('aria-label', 'Next slide');
  next.textContent = '›';
  next.addEventListener('click', () => go(index + 1));

  function startAuto() {
    stopAuto();
    timer = setInterval(() => go(index + 1), 4000);
  }
  function stopAuto() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  wrap.addEventListener('mouseenter', stopAuto);
  wrap.addEventListener('mouseleave', startAuto);
  track.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  track.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 40) go(dx < 0 ? index + 1 : index - 1);
  });

  wrap.append(track, prev, next, dotsWrap);
  startAuto();
  return wrap;
}
