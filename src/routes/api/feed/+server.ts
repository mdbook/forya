import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { config } from '$lib/server/config';
import { getFeed, itemsAfter, seededShuffle } from '$lib/server/videos';
import { hiddenSetSync } from '$lib/server/hidden';
import { enrichItems } from '$lib/server/probe';

// GET /api/feed → { feed, items: [...], warming } (SPEC §3).
// Default order is name-asc (a stable total order; 0.7.0 dropped the per-file
// stat that mtime-desc needed). `?shuffle=1&seed=N` returns a deterministic
// seeded shuffle so client paging stays stable across requests. `?after=<name>&limit=L`
// (0.19.0) continues after the named item — the page feed lazy-loads with it, threading
// the same `seed`, so a clip added, removed or hidden mid-session causes no repeat or gap.
// `?offset=O&limit=L` (0.3.1) still paginates by position AFTER ordering, for API consumers.
// No params → the full list (the original contract).
// Stateless; no-cache. The manifest is served-stale-while-revalidate from memory
// (getFeed never blocks on a CIFS scan); `warming` is true only on a cold start.
export const GET: RequestHandler = async ({ url }) => {
	const { items, warming } = getFeed();

	// Server-side hide (0.8.3): drop hidden names BEFORE ordering/paging so `total`
	// and offsets are over the VISIBLE set. `hiddenSetSync` is a ZERO-fs in-memory
	// read (warmed at boot), so the ~30ms cheap-scan stays cheap; the `.size` guard
	// keeps the response byte-identical to pre-0.8.3 when nothing is hidden.
	const hidden = hiddenSetSync();
	const visible = hidden.size ? items.filter((it) => !hidden.has(it.name)) : items;

	let ordered = visible;
	let seed: number | null = null;
	if (url.searchParams.get('shuffle') === '1') {
		seed = Number.parseInt(url.searchParams.get('seed') ?? '0', 10) || 0;
		ordered = seededShuffle(visible, seed);
	}

	const after = url.searchParams.get('after');
	if (after !== null) ordered = itemsAfter(ordered, after, seed);

	const offsetParam = url.searchParams.get('offset');
	const limitParam = url.searchParams.get('limit');
	let page = ordered;
	if (offsetParam !== null || limitParam !== null) {
		const offset = Math.max(0, Number.parseInt(offsetParam ?? '0', 10) || 0);
		const limit = Number.parseInt(limitParam ?? '', 10);
		const end = Number.isFinite(limit) && limit > 0 ? offset + limit : undefined;
		page = ordered.slice(offset, end);
	}

	// Additive metadata enrichment on the returned page only (0.5/M2); identity
	// when DATA_DIR is off, so the response is byte-identical without the feature.
	const enriched = await enrichItems(page);

	return json(
		{ feed: config.feedName, items: enriched, warming },
		{ headers: { 'cache-control': 'no-cache' } }
	);
};
