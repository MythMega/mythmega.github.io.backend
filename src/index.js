/**
 * Backend Cloudflare Worker de GameChartGussr.
 *
 * Routes :
 *   GET /GCG/steam?steamid=<SteamID64>
 *       Renvoie la reponse brute de l'API Steam GetOwnedGames
 *       (jeux possedes + playtime_forever + img_icon_url).
 *
 *   GET /GCG/twitch?pseudo=<pseudo>&limit=<n>
 *       Recherche le streamer sur SullyGnome puis renvoie ses jeux.
 *   GET /GCG/twitch?sullyid=<id>&limit=<n>
 *       Renvoie directement les jeux d'un ID SullyGnome connu.
 *       Reponse : { streamer?: { name, sullyId, boxArtUrl }, games: [...] }
 *       ou chaque jeu est { name, slug, streamTimeMinutes, boxArtUrl, rank }.
 *
 * Toutes les reponses portent les en-tetes CORS (appel depuis le navigateur).
 */

const SULLY_BASE = 'https://sullygnome.com';
const TWITCH_PERIOD_DAYS = 7300;
const TWITCH_PAGE_SIZE = 100;
const TWITCH_DEFAULT_LIMIT = 50;
const TWITCH_MAX_LIMIT = 200;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    console.log('Path:', url.pathname);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/GCG/steam') {
      return handleSteam(url, env);
    }

    if (url.pathname === '/GCG/twitch') {
      return handleTwitch(url, env);
    }

    return json({ error: 'Not found' }, 404);
  },
};

/* ------------------------------- Steam ------------------------------- */

async function handleSteam(url, env) {
  const steamId = url.searchParams.get('steamid');
  const apiKey = env.STEAM_API_KEY;

  if (!steamId || !apiKey) {
    return json(
      { error: 'Missing parameters', steamid: steamId || '', apiKey: apiKey ? 'present' : 'missing' },
      400
    );
  }

  try {
    const apiUrl =
      `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}` +
      `&steamid=${encodeURIComponent(steamId)}&include_appinfo=true`;
    const res = await fetch(apiUrl);
    const data = await res.json();
    return json(data, res.ok ? 200 : 502);
  } catch (err) {
    console.error('Steam fetch error:', err);
    return json({ error: err.message }, 500);
  }
}

/* ------------------------------- Twitch ------------------------------ */

async function handleTwitch(url, env) {
  const pseudo = (url.searchParams.get('pseudo') || '').trim();
  const sullyIdParam = (url.searchParams.get('sullyid') || '').trim();

  let limit = Number(url.searchParams.get('limit')) || TWITCH_DEFAULT_LIMIT;
  limit = Math.max(1, Math.min(TWITCH_MAX_LIMIT, Math.floor(limit)));

  if (!pseudo && !sullyIdParam) {
    return json({ error: 'Missing parameter: pseudo or sullyid' }, 400);
  }

  try {
    let streamer = null;

    if (pseudo) {
      streamer = await searchStreamer(pseudo, env);
      if (!streamer) {
        return json({ error: 'Streamer not found' }, 404);
      }
    }

    const sullyId = streamer ? streamer.sullyId : Number(sullyIdParam);
    if (!Number.isFinite(sullyId) || sullyId <= 0) {
      return json({ error: 'Invalid sullyid' }, 400);
    }

    const games = await fetchGames(sullyId, limit, env);

    if (streamer) {
      return json({ streamer, games });
    }
    return json({ games });
  } catch (err) {
    console.error('Twitch fetch error:', err);
    return json({ error: err.message }, 502);
  }
}

const DIRECT_SULLY_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'GameChartGussr/1.0',
};

const RELAY_BASE = 'https://r.jina.ai/';
const SULLY_CACHE_SECONDS = 600;

/** Fetch direct SullyGnome (fonctionne en local, pas depuis un Worker). */
async function sullyFetchDirect(path) {
  const res = await fetch(`${SULLY_BASE}${path}`, {
    headers: DIRECT_SULLY_HEADERS,
  });
  if (!res.ok) {
    throw new Error(`SullyGnome HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * Lit une URL SullyGnome via le relais r.jina.ai.
 *
 * Un fetch direct depuis un Cloudflare Worker est refuse par SullyGnome
 * (HTTP 403 : le WAF bloque les IP sortantes des Workers). Le relais
 * recupere la page depuis ses propres serveurs. Sans cle API, le relais
 * partage un quota par IP et repond souvent 429 depuis Workers : definissez
 * le secret JINA_API_KEY (`wrangler secret put JINA_API_KEY`).
 */
async function sullyFetchRelay(path, env) {
  const relayUrl = `${RELAY_BASE}${SULLY_BASE}${path}`;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(relayUrl, { method: 'GET' });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return await hit.json();
    } catch {
      // cache indisponible (ex. workers.dev) : on continue sans
    }
  }

  const headers = {
    Accept: 'application/json',
    'X-Return-Format': 'text',
  };
  if (env && env.JINA_API_KEY) {
    headers.Authorization = `Bearer ${env.JINA_API_KEY}`;
  }

  const res = await fetch(relayUrl, { headers, cf: { cacheTtl: 0 } });
  if (!res.ok) {
    if (res.status === 429 && !(env && env.JINA_API_KEY)) {
      throw new Error(
        'Relais SullyGnome sature (429) : definissez le secret JINA_API_KEY dans le worker'
      );
    }
    throw new Error(`SullyGnome relais HTTP ${res.status}`);
  }

  const payload = await res.json();
  const content = payload && payload.data && payload.data.text;
  if (!content) {
    throw new Error('SullyGnome relais : reponse vide');
  }

  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error('SullyGnome relais : reponse non JSON');
  }

  if (cache) {
    try {
      const cached = new Response(JSON.stringify(data), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${SULLY_CACHE_SECONDS}`,
        },
      });
      await cache.put(cacheKey, cached);
    } catch {
      // cache indisponible (ex. workers.dev) : on continue sans
    }
  }

  return data;
}

async function sullyFetch(path, env) {
  // Avec une cle Jina, on passe directement par le relais (le direct est
  // toujours refuse depuis Workers). Sans cle, on tente le direct (utile en
  // local) puis le relais.
  if (env && env.JINA_API_KEY) {
    return sullyFetchRelay(path, env);
  }
  try {
    return await sullyFetchDirect(path);
  } catch {
    return sullyFetchRelay(path, env);
  }
}

async function searchStreamer(pseudo, env) {
  const rows = await sullyFetch(`/api/standardsearch/${encodeURIComponent(pseudo)}`, env);
  if (!Array.isArray(rows) || rows.length === 0) return null;

  const candidate =
    rows.find((entry) => Number(entry.itemtype) === 1) ||
    rows.find((entry) => entry.siteurl);
  if (!candidate) return null;

  return {
    name: candidate.displaytext || candidate.siteurl,
    sullyId: Number(candidate.value),
    boxArtUrl: candidate.boxart || '',
  };
}

async function fetchGames(sullyId, limit, env) {
  const offsets = [];
  for (let offset = 0; offset < limit; offset += TWITCH_PAGE_SIZE) {
    offsets.push(offset);
  }

  const results = await Promise.all(
    offsets.map((offset) =>
      sullyFetch(
        `/api/tables/channeltables/games/${TWITCH_PERIOD_DAYS}/${sullyId}/%20/1/2/desc/${offset}/${TWITCH_PAGE_SIZE}`,
        env
      ).catch(() => null)
    )
  );

  const rows = results.flatMap((result) =>
    result && Array.isArray(result.data) ? result.data : []
  );

  return rows
    .map(parseGameRow)
    .filter(Boolean)
    .slice(0, limit);
}

function upgradeBoxArt(url) {
  if (!url) return '';
  const clean = String(url).split('?')[0];
  return clean.replace(/-(\d+)x(\d+)/, '-285x380');
}

function parseGameRow(row) {
  if (!row || !row.gamesplayed) return null;

  const [name, slug = '', boxArt = ''] = String(row.gamesplayed).split('|');
  const streamTimeMinutes = Number(row.streamtime) || 0;

  if (!name || streamTimeMinutes <= 0) return null;

  return {
    name: name.trim(),
    slug: slug.trim(),
    streamTimeMinutes,
    boxArtUrl: upgradeBoxArt(boxArt.trim()),
    rank: Number(row.rownum) || 0,
  };
}

/* ------------------------------- Utils ------------------------------- */

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
