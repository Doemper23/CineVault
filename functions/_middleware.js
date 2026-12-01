// A régi cinevault.domapp.link címet átirányítja az új dometeka.domapp.link-re
// (útvonallal és query-vel együtt). 302, hogy a 2 hetes Netlify-tartalék idején
// a böngésző ne jegyezze meg véglegesen; utána 301-re cserélhető.
const OLD_HOST = 'cinevault.domapp.link';
const NEW_HOST = 'dometeka.domapp.link';

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname === OLD_HOST) {
    url.hostname = NEW_HOST;
    return Response.redirect(url.toString(), 302);
  }
  return next();
}
