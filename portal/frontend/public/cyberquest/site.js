const menu = document.querySelector('.menu');
menu.onclick = () => menu.setAttribute('aria-expanded', document.querySelector('nav').classList.toggle('open'));
function closeMenu() {
  menu.setAttribute('aria-expanded', 'false');
  document.querySelector('nav').classList.remove('open');
}
document.querySelector('nav').addEventListener('click', event => {
  if (event.target.closest('a')) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    menu.focus();
  }
});
for (const card of document.querySelectorAll('#tasks details.module')) {
  const summary = card.querySelector('summary');
  let mouseInside = false;
  let openedByHover = false;

  function closeHoverPreview() {
    if (openedByHover && !mouseInside) {
      card.open = false;
      openedByHover = false;
    }
  }

  card.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return;
    mouseInside = true;
    if (!card.open) {
      card.open = true;
      openedByHover = true;
    }
  });
  card.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse') return;
    mouseInside = false;
    if (!card.contains(document.activeElement)) closeHoverPreview();
  });
  card.addEventListener('focusout', event => {
    if (!card.contains(event.relatedTarget)) closeHoverPreview();
  });
  summary.addEventListener('click', event => {
    if (event.pointerType === 'mouse' && openedByHover) {
      event.preventDefault();
    } else {
      openedByHover = false;
    }
  });
}

const competition = fetch('/api/competition', { cache: 'no-store' })
  .then(response => response.ok ? response.json() : null)
  .then(event => event && { ...event, receivedAt: Date.now() })
  .catch(() => null);
const apply = document.querySelector('#apply');
const eventStart = document.querySelector('#event-start');
if (apply) {
  competition.then(event => {
    const offset = event?.server_time ? Date.parse(event.server_time) - event.receivedAt : 0;
    const registrationEnd = Date.parse(event?.registration_end ?? '2027-02-13T00:00:00+03:00');
    const start = Date.parse(event ? event.task_start : eventStart.dateTime);
    const clock = document.querySelector('.clock');
    const label = document.querySelector('#task-countdown');
    const cells = clock.querySelectorAll('b');
    function updateTimer() {
      const now = Date.now() + offset;
      if (now >= registrationEnd && apply.getAttribute('href') === '/register') {
        apply.href = '/login';
        apply.textContent = 'Вход';
        document.querySelectorAll('a[href="/register"]').forEach(link => link.href = '#register');
      }
      if (start > now) {
        const seconds = Math.ceil((start - now) / 1000);
        const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
        cells.forEach((cell, i) => cell.textContent = String(values[i]).padStart(2, '0'));
      } else {
        clock.style.display = 'none';
        label.textContent = event?.end && now >= Date.parse(event.end) ? 'Олимпиада завершена'
          : event?.tasks_visible ? 'Решение заданий началось' : 'Ожидаем открытия заданий';
        if (now >= registrationEnd) clearInterval(timer);
      }
    }
    const timer = setInterval(updateTimer, 1000);
    updateTimer();
  });
}

const frames = Array.from(document.querySelectorAll('.frame'));
let current = 0;
const blackout = document.querySelector('#blackout');
let transitionRunning = false;
function selectedIndex() {
  const sectionHash = location.hash === '#dates' ? '#about' : location.hash;
  return Math.max(0, frames.findIndex(frame => '#' + frame.id === sectionHash));
}
function showSection(index, focus) {
  const active = frames[index];
  frames.forEach(frame => frame.hidden = frame !== active);
  current = index;
  document.querySelector('#nav-register').hidden = active.id === 'register';
  document.querySelectorAll('nav a').forEach(link => {
    if (link.hash === '#' + active.id) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  menu.setAttribute('aria-expanded','false');
  document.querySelector('nav').classList.remove('open');
  if (focus) {active.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});}
}
async function fade(from, to, duration) {
  const animation = blackout.animate([{opacity:from}, {opacity:to}], {duration, easing:'ease-in-out', fill:'forwards'});
  await animation.finished;
  blackout.style.opacity = to;
  animation.cancel();
}
async function changeSection() {
  if (transitionRunning || selectedIndex() === current) return;
  transitionRunning = true;
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      showSection(selectedIndex(), true);
    } else {
      blackout.classList.add('exposing');
      await fade(0, 1, 450);
      await new Promise(resolve => setTimeout(resolve, 100));
      showSection(selectedIndex(), true);
      await fade(1, 0, 450);
    }
  } finally {
    blackout.classList.remove('exposing');
    transitionRunning = false;
  }
  if (selectedIndex() !== current) changeSection();
}
function step(delta) {
  const frame = frames[selectedIndex() + delta];
  if (frame) location.hash = frame.id;
}
window.addEventListener('hashchange', changeSection);
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowLeft') step(-1);
  if (event.key === 'ArrowRight') step(1);
});
const screenArea = document.querySelector('.screen');
let start;
screenArea.addEventListener('touchstart', e => {start = e.touches.length === 1 ? e.touches[0] : null;}, {passive:true});
screenArea.addEventListener('touchcancel', () => start = null);
screenArea.addEventListener('touchend', e => {
  if (!start) return;
  const dx = e.changedTouches[0].clientX - start.clientX;
  const dy = e.changedTouches[0].clientY - start.clientY;
  if (Math.abs(dx) > 55 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
  start = null;
}, {passive:true});
showSection(selectedIndex(), false);

if (eventStart) {
  const formatEvent = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
  competition
    .then(event => {
      if (!event) return;
      if (event.task_start) {
        eventStart.dateTime = event.task_start;
        eventStart.textContent = formatEvent.format(new Date(event.task_start)) + ' МСК';
      }
      if (event.end) {
        const finish = document.createElement('div');
        const label = document.createElement('dt');
        const value = document.createElement('dd');
        label.textContent = 'Финиш олимпиады';
        value.textContent = formatEvent.format(new Date(event.end)) + ' МСК';
        finish.append(label, value);
        document.querySelector('#about dl')?.append(finish);
      }
    }).catch(() => {});
}
