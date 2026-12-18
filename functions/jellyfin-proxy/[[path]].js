// Jellyfin-továbbító (Cloudflare Pages Function).
// A Netlify `_redirects` sorát váltja ki:
//   /jellyfin-proxy/*  https://doemper.indigo.usbx.me/jellyfin/:splat  200!
// Minden metódust, fejlécet, query-t és törzset változatlanul továbbít, és a választ
// (státusz, fejlécek, törzs) változatlanul adja vissza. Csak API-hívások és
// posztertképek mennek rajta, videó nem.
const DEFAULT_UPSTREAM = 'https://doemper.indigo.usbx.me/jellyfin';

export async function onRequest({ request, env }) {
  const upstream = (env.JELLYFIN_UPSTREAM || DEFAULT_UPSTREAM).replace(/\/+$/, '');
  const url = new URL(request.url);
  // A nyers (kódolt) útvonalat visszük tovább, hogy az ékezetes/speciális karakterek ne változzanak.
  const rest = url.pathname.replace(/^\/jellyfin-proxy/, '');
  const target = upstream + rest + url.search;

  const headers = new Headers(request.headers);
  for (const h of ['host', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-forwarded-proto', 'x-real-ip']) {
    headers.delete(h);
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const res = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });

  // A fejléceket változatlanul adjuk vissza (a Netlify-proxy is így tett; a poszterek
  // böngészős gyorsítótárazását a Jellyfin fejlécei szabályozzák).
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: new Headers(res.headers) });
}
