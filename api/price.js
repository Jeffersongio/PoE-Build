export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const tradeUrl = String(req.query.tradeUrl || '').trim();
    if (!tradeUrl) {
      res.status(400).json({ error: 'Missing tradeUrl query param' });
      return;
    }

    let league = '';
    let id = '';
    try {
      const u = new URL(tradeUrl);
      const m = u.pathname.match(/^\/trade\/search\/([^/]+)\/([^/]+)$/);
      if (m) {
        league = m[1];
        id = m[2];
      }
    } catch {}

    if (!league || !id) {
      res.status(400).json({ error: 'Invalid tradeUrl. Expected /trade/search/<league>/<id>' });
      return;
    }

    const searchApiUrl = `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(id)}`;
    const searchResp = await fetch(searchApiUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!searchResp.ok) {
      const txt = await searchResp.text().catch(() => '');
      res.status(502).json({ error: `trade search failed: ${searchResp.status}`, details: txt.slice(0, 200) });
      return;
    }
    const searchData = await searchResp.json();
    const ids = Array.isArray(searchData?.result) ? searchData.result.slice(0, 10) : [];
    if (!ids.length) {
      res.status(200).json({ chaos: '', divine: '', note: 'no results' });
      return;
    }

    const fetchApiUrl = `https://www.pathofexile.com/api/trade/fetch/${ids.map(encodeURIComponent).join(',')}?query=${encodeURIComponent(id)}`;
    const fetchResp = await fetch(fetchApiUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!fetchResp.ok) {
      const txt = await fetchResp.text().catch(() => '');
      res.status(502).json({ error: `trade fetch failed: ${fetchResp.status}`, details: txt.slice(0, 200) });
      return;
    }
    const fetchData = await fetchResp.json();
    const results = Array.isArray(fetchData?.result) ? fetchData.result : [];

    let bestChaos = null;
    let bestDiv = null;
    for (const r of results) {
      const price = r?.listing?.price;
      const amount = price?.amount;
      const currency = String(price?.currency || '').toLowerCase();
      if (typeof amount !== 'number' || !isFinite(amount) || amount <= 0) continue;
      if (currency === 'chaos') {
        if (bestChaos === null || amount < bestChaos) bestChaos = amount;
      } else if (currency === 'divine') {
        if (bestDiv === null || amount < bestDiv) bestDiv = amount;
      }
    }

    res.status(200).json({
      chaos: bestChaos !== null ? String(bestChaos) : '',
      divine: bestDiv !== null ? String(bestDiv) : '',
    });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'Internal error' });
  }
}
