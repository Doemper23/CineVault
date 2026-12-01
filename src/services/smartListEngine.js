const SEMANTIC_RULES = [
  {
    keywords: ['olasz', 'italian', 'italy', 'róma', 'szicília', 'fellini', 'sorrentino', 'tornatore'],
    label: 'Olasz filmes kötődés',
    test: (m) =>
      m.countries.some((c) => c.toLowerCase().includes('olasz') || c.toLowerCase().includes('italy')) ||
      m.tags.some((t) => ['olasz', 'róma', 'szicília', 'neorealizmus', 'fellini'].includes(t.toLowerCase())),
  },
  {
    keywords: ['gasztro', 'étel', 'főzés', 'étterem', 'konyha', 'vacsora', 'séf', 'chef', 'ramen', 'sushi', 'food', 'kaja'],
    label: 'Gasztronómiai tematika',
    test: (m) =>
      m.tags.some((t) =>
        ['gasztro', 'étterem', 'főzés', 'ramen', 'sushi', 'street-food', 'fine-dining', 'francia-konyha', 'timpano'].includes(
          t.toLowerCase()
        )
      ) ||
      /séf|étterem|konyha|vacsora|ramen|sushi|szakács|menü/i.test(`${m.name} ${m.overview}`),
  },
  {
    keywords: ['európai', 'european', 'európa'],
    label: 'Európai gyártás',
    test: (m) =>
      m.countries.some((c) =>
        ['olaszország', 'franciaország', 'egyesült királyság', 'írország', 'dánia', 'belgium', 'németország', 'spanyolország'].includes(
          c.toLowerCase()
        )
      ),
  },
  {
    keywords: ['ázsiai', 'japán', 'koreai', 'hongkong', 'asian'],
    label: 'Ázsiai mozi',
    test: (m) =>
      m.countries.some((c) => ['japán', 'dél-korea', 'hongkong', 'kína', 'tajvan'].includes(c.toLowerCase())),
  },
  {
    keywords: ['kult', 'cult', 'klasszikus'],
    label: 'Kultfilm / Klasszikus',
    test: (m) => m.tags.some((t) => ['kult', 'klasszikus', 'oscar-díjas', 'cannes'].includes(t.toLowerCase())),
  },
  {
    keywords: ['cyberpunk', 'noir', 'neo-noir', 'sötét'],
    label: 'Neo-noir / Cyberpunk hangulat',
    test: (m) => m.tags.some((t) => ['cyberpunk', 'neo-noir', 'disztópia'].includes(t.toLowerCase())),
  },
  {
    keywords: ['sziget', 'island', 'tenger'],
    label: 'Elszigetelt szigeti helyszín',
    test: (m) => m.tags.some((t) => t.toLowerCase().includes('sziget')) || /sziget/i.test(m.overview),
  },
  {
    keywords: ['90-es', 'kilencvenes', '1990'],
    label: '1990-es évekbeli megjelenés',
    test: (m) => m.year >= 1990 && m.year <= 1999,
  },
  {
    keywords: ['80-as', 'nyolcvanas', '1980'],
    label: '1980-as évekbeli megjelenés',
    test: (m) => m.year >= 1980 && m.year <= 1989,
  },
];

export async function generateSmartListFromPrompt(promptText, movies) {
  const cleanPrompt = promptText.trim();
  const lower = cleanPrompt.toLowerCase();
  const apiKey = import.meta.env?.VITE_GEMINI_API_KEY;

  if (apiKey) {
    try {
      const compactCatalog = movies.map((m) => ({
        id: m.id,
        name: m.name,
        originalTitle: m.originalTitle,
        year: m.year,
        rating: m.communityRating,
        genres: m.genres,
        tags: m.tags,
        countries: m.countries,
        director: m.director,
        played: m.played,
        overview: m.overview.slice(0, 140),
      }));

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Te egy filmes kurátor asszisztens vagy. A felhasználó kérése: "${cleanPrompt}".
Válogasd ki a legjobban illeszkedő filmeket az alábbi Jellyfin katalógusból, és adj vissza CSAK érvényes JSON objektumot ebben a formátumban:
{"suggestedTitle": "Rövid magyar listanév", "description": "1 mondatos leírás", "picks": [{"id": "film-id", "reason": "Rövid magyar indoklás"}]}

Katalógus:
${JSON.stringify(compactCatalog)}`,
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (res.ok) {
        const data = await res.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        const parsed = JSON.parse(rawText);
        if (Array.isArray(parsed.picks) && parsed.picks.length > 0) {
          const validPicks = parsed.picks
            .map((p) => {
              const movie = movies.find((m) => m.id === p.id);
              return movie ? { movie, reason: p.reason || 'AI egyezés' } : null;
            })
            .filter(Boolean);

          if (validPicks.length > 0) {
            return {
              suggestedTitle: parsed.suggestedTitle || cleanPrompt,
              description: parsed.description || `AI válogatás: ${cleanPrompt}`,
              picks: validPicks,
              source: 'gemini-api',
            };
          }
        }
      }
    } catch (err) {
      console.warn('Gemini API fallback helyi motorra:', err);
    }
  }

  const requireUnwatched = /meg nem nézett|nem láttam|új|unwatched/i.test(lower);
  const requireWatched = /már láttam|látott|újranézős/i.test(lower);

  const ratingMatch = lower.match(/(\d(?:[.,]\d)?)\s*(?:felett|fölött|\+)/);
  const minRating = ratingMatch ? parseFloat(ratingMatch[1].replace(',', '.')) : 0;

  const activeSemanticRules = SEMANTIC_RULES.filter((rule) =>
    rule.keywords.some((kw) => lower.includes(kw))
  );

  const tokens = lower
    .replace(/[^a-záéíóöőúüű0-9\s-]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['filmek', 'film', 'legyen', 'kérek', 'adj', 'listát', 'felett', 'nem', 'meg'].includes(w));

  const scored = movies
    .map((movie) => {
      if (requireUnwatched && movie.played) return null;
      if (requireWatched && !movie.played) return null;
      if (minRating > 0 && movie.communityRating < minRating) return null;

      let score = 0;
      const reasons = [];

      for (const rule of activeSemanticRules) {
        if (rule.test(movie)) {
          score += 5;
          reasons.push(rule.label);
        }
      }

      const haystack = [
        movie.name,
        movie.originalTitle,
        movie.director,
        ...movie.actors,
        ...movie.genres,
        ...movie.tags,
        ...movie.countries,
        movie.overview,
        String(movie.year),
      ]
        .join(' ')
        .toLowerCase();

      for (const token of tokens) {
        if (haystack.includes(token)) {
          score += 2;
          if (!reasons.includes(`Egyezés: "${token}"`)) {
            reasons.push(`Egyezés: "${token}"`);
          }
        }
      }

      if (minRating > 0 && movie.communityRating >= minRating) {
        score += 2;
        reasons.push(`IMDb ${movie.communityRating.toFixed(1)} ≥ ${minRating}`);
      }

      if (requireUnwatched && !movie.played) {
        score += 1;
        reasons.push('Még nem látott');
      }

      if (score === 0) return null;

      return {
        movie,
        score,
        reason: reasons.slice(0, 2).join(' • ') || 'Katalógus egyezés',
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || b.movie.communityRating - a.movie.communityRating);

  const capitalizedTitle =
    cleanPrompt.charAt(0).toUpperCase() + cleanPrompt.slice(1);

  return {
    suggestedTitle: capitalizedTitle || 'Okos válogatás',
    description: `${scored.length} találat a kérésed alapján: „${cleanPrompt}”`,
    picks: scored,
    source: 'local-engine',
  };
}
