# Dömetéka (volt CineVault)

Személyes mozikatalógus a saját Jellyfin-könyvtárhoz: keresés, okoskereső (Supabase-címkék), saját listák, Watchlist.
Egyetlen felhasználó (Döme) használja.

## Élő cím és élesítés
- **https://dometeka.domapp.link** (a régi `cinevault.domapp.link` 302-vel ide irányít, `functions/_middleware.js`).
- Hosting: Cloudflare Pages, `dometeka` projekt, GitHubhoz kötve. **Az élesítés = push az alapértelmezett ágra**
  (`claude/ecstatic-hypatia-4vbscx`), build: `npm run build` → `dist`, Node 22. A munka külön `claude/…` ágon folyjon,
  és csak jóváhagyás után kerüljön az alapértelmezett ágra.
- Tartalék: a régi Netlify-oldal (https://cinevault-jellyfin.netlify.app) 2026-12-15-ig marad, utána törölhető. Már nem frissül.
- **Verziószám** (a név mögött, a `package.json`-ból): minden élesítés előtt `npm version minor --no-git-tag-version` (új funkció), `patch` (javítás) vagy `major` (nagy átalakulás).

## Jellyfin-továbbító
- `functions/jellyfin-proxy/[[path]].js` (Pages Function): a `/jellyfin-proxy/*` kéréseket változatlanul továbbítja a
  `https://doemper.indigo.usbx.me/jellyfin` címre (metódus, fejlécek, query, törzs; a válasz is változatlan).
  A cél felülírható a `JELLYFIN_UPSTREAM` környezeti változóval. Csak API-hívások és posztertképek mennek rajta, videó nem.
- Helyi fejlesztéshez a `vite.config.js` proxyja ugyanezt csinálja.

## Belépés és adattárolás
- Egyetlen belépés: a Dömetéka-fiók (Supabase Auth, e-mail + jelszó; a régi CineBro-belépés).
- `public.dm_user_data` (felhasználónként egy sor, RLS: csak a saját sor): `custom_lists`, `watchlist`, `jellyfin`
  (szerver, felhasználó, Jellyfin-kulcs, **eszközazonosító**). Minden eszköz ugyanazt a Jellyfin-kulcsot és eszközazonosítót
  használja, ezért más eszközön nem kell Jellyfin-jelszó; új Jellyfin-belépés csak 401/403-nál kell.
- A böngészőben csak a Supabase-munkamenet, az eszközazonosító és a könyvtár gyorsítótára (IndexedDB) marad; listaadat nem.
- A Jellyfin `X-Emby-Authorization` fejlécében a `Client="CineVault"` szándékosan változatlan (eszköz-azonosság).
- Supabase-projekt: `yykrimvaagjqqovkdjfo` (közös az ETELE Termek és a Rossz Kedv Esetére appal; más app tábláihoz ne nyúlj).
  Edge functionök: `supabase/functions/cinevault-search`, `cinevault-tag` (CORS `*`).
- Gyorsítótár-táblák (olvasás: belépett felhasználó, írás: csak admin): `dm_tmdb_crew` (operatőrök, `dometeka-crew`),
  `dm_letterboxd` (Letterboxd-átlag 0.5–5, `dometeka-letterboxd`). A Letterboxdnak nincs nyilvános API-ja: a függvény a
  `letterboxd.com/tmdb/{id}/` oldal JSON-LD-jéből olvas, kis adagokban; 429/403-nál leáll. Az adat 60 naponként frissül.
- Az „Értékelés” (összesített pontszám, 0–10; ez látszik a plakátokon is): bayesi átlag, a szabály és a paraméterek
  a `src/services/ratings.js`-ben. Források: IMDb (átlag + szavazatszám a `dm_imdb`-ből; a `dometeka-imdb` függvény az
  IMDb nem kereskedelmi adatcsomagjából – datasets.imdbws.com/title.ratings.tsv.gz – frissíti, legfeljebb hetente, egy
  hívással; forrásmegjelölés kötelező, az Advanced fül alján van), TMDb fél súllyal (átlag + szavazatszám a `dm_tmdb_crew`-ból; a Jellyfin CommunityRating
  is TMDb-érték), Letterboxd ×2 (szavazatszámmal), Rotten Tomatoes ÷10 (fél súllyal, darabszám nélkül). Forrásonként
  súly = alapsúly × n/(n+k); az eredmény a semleges 6.5 felé húzódik, így a kevés szavazatú szélső értékek nem kerülnek előre.
- Spec & Settings fül (alsó menü, régen Specs): a teljes könyvtár fájladatai (Jellyfin MediaSources, lapozva), szűrés felbontásra, HDR-re,
  kódekre, hangra; cserére jelölés kiírt szabályokkal (`REPLACE_RULES`, `src/services/techSpecs.js`); duplikációkeresés
  (egy tétel több fájllal, illetve külön tételek azonos TMDb/IMDb-azonosítóval vagy címmel+évvel). Az adatok az IndexedDB-ben
  gyorsítótárazva, naponta frissülnek. Itt van a Jellyfin-kapcsolat, a könyvtár újratöltése és az okoskereső-szinkron is.
- A Könyvtár rendezése és nézete (plakátrács / sávos lista) eszközönként a `localStorage`-ban marad meg.

## Funkciók röviden

- **Filmek / Sorozatok kapcsoló** (fejléc, a logó mellett): csak akkor jelenik meg, ha a Jellyfinben van sorozat. A sorozat-nézet egyszerű: keresés, rendezés (név, év, hozzáadás, epizódszám), évadonkénti epizódlista címmel, leírással, szereplőkkel; epizódonként és évadonként állítható a látott-állapot, epizódonként feliratot is lehet keresni. A Sorozatok gomb (és a lista melletti frissítés gomb) új fájlokat keres a szerveren, újratölti a listát, és a hiányos sorozatok adatait a Jellyfinen át pótolja (TMDb). Listák, specifikációk és értékelések itt nincsenek.
- **Toplisták** (alsó menü): évenkénti top 100 a kritikusi év végi listákból, 100-tól 1-ig, évválasztóval, látottsági aránnyal és
  „Fent van a Dömetékában” jelzéssel; a címre kattintva adatlap. Könyvtári filmnél a látottság a Jellyfinből jön (és oda íródik),
  a többinél a `dm_user_data.seen_films` oszlopba. A 2000–2026-os évek zárolt fájlok: `public/toplists/{év}.json` + `index.json`,
  ezek évente egyszer bővülnek. A „Következő év toplistájának elkészítése” gomb (Spec & Settings) a `dometeka-toplist` Edge Functiont
  hívja (CriticsTop10 + yearendlists.com amerikai, brit, kanadai és európai kiadói), és vázlatot tesz a `dm_toplists` táblába
  (`published = false`, csak az admin látja). A vázlat a Toplisták fülön hagyható jóvá vagy vethető el; jóváhagyás után nem módosul.
  Pontozás: `supabase/functions/dometeka-toplist/logic.js`. A `basis` mező: A = kritikusi listák, B = egyetlen szaklista, Metacritic
  vagy nagy díj, C = IMDb/TMDb közönségkedvenc. A 2026-os lista még a korábbi pontozással készült.
- **Nyerőgép** (fejléc, kockaikon): három pörgő plakáthenger, „tartom” gombokkal; alapból a még nem látott filmekből választ.
- **Statisztika** (fejléc): darabszám, látott arány, játékidő, műfaj/évtized/rendező/színész eloszlás, a Specs-ből lemezterület és felbontások.
- **Hasonló a könyvtáradból** (adatlap): közös rendező, operatőr, műfaj, színészek alapján.
- **Törlés**: adatlapon és a Specs oldalon; a Jellyfin a fájlt (saját mappás filmnél a mappát) a lemezről is törli. A Specs „Kijelölés” módja tömeges törlést tesz lehetővé, a „TÖRLÉS” szó beírásával.
- **Setup-illeszkedés** (adatlap Technikai adatok + Specs ikon és „Setup” szűrő): zöld = ideális (4K, HDR10/HDR10+/HLG vagy DV+HDR10, HEVC, legalább 5.1 hang), sárga = jó, de nem ideális (1080p, csak DV, 4K SDR, AV1/VP9, 4K H.264, sztereó), piros = csere ajánlott. A szabályok: `src/services/setupFit.js` (Samsung Q7F + Apple TV 4K + Sony HT-S40R).
- **Értékelés színkód**: ≥7,5 zöld, ≥6,5 sárga, ≥5,5 narancs, alatta piros.

## Színvilág
- Kék–lila márkaszín: `brand` skála a `tailwind.config.js`-ben; kiemelő gombok `from-blue-500 to-violet-600` átmenettel.
  A kapcsolat-állapot pötty szándékosan borostyán (figyelmeztetés).

## Fejlesztés
```bash
npm ci
npm run dev     # http://localhost:5173
npm run build
```
