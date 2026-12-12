const menu = document.querySelector('.menu');
menu.onclick = () => menu.setAttribute('aria-expanded', document.querySelector('nav').classList.toggle('open'));
const apply = document.querySelector('#apply');
if (apply) {
  const deadline = Date.parse('2027-02-13T00:00:00+03:00');
  function updateTimer() {
    const seconds = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
    const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
    document.querySelectorAll('.clock b').forEach((cell, i) => cell.textContent = String(values[i]).padStart(2, '0'));
    if (Date.now() >= deadline) {
      apply.removeAttribute('href');
      apply.setAttribute('aria-disabled', 'true');
      apply.textContent = 'Регистрация завершена';
      document.querySelectorAll('a[href="/register"]').forEach(link => link.href = '#register');
    }
  }
  updateTimer();
  setInterval(updateTimer, 1000);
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
