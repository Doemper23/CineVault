// A nyitóképernyő (index.html, #splash) levétele: megvárja a betűtípust és az első képernyőn látszó borítókat is.
// Ha ez az app hibája miatt elmarad, az index.html CSS-e 8 mp után magától leveszi.
export async function hideSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  await new Promise((r) => setTimeout(r, 50)); // a lista kirajzolása
  const pending = [...document.querySelectorAll('main img')].filter((img) => {
    const { top, bottom, width } = img.getBoundingClientRect();
    return !img.complete && width > 0 && bottom > 0 && top < window.innerHeight;
  });
  const images = pending.map((img) => new Promise((r) => ['load', 'error'].forEach((ev) => img.addEventListener(ev, r, { once: true }))));
  await Promise.race([Promise.all([document.fonts?.ready, ...images]), new Promise((r) => setTimeout(r, 2500))]);
  el.classList.add('done');
  setTimeout(() => el.remove(), 300);
}
