import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { config } from '$lib/server/config';
import { shareEnabled, shareUrl, readShares } from '$lib/server/share';
import { currentOwner } from '$lib/server/owner';

// GET /api/share → { shares: [{ name, url, created }] }, oldest first (0.19.0): every link that
// works right now, so it can be checked and revoked (DELETE /api/share/<name>). The response
// holds live capability URLs, so like the rest of `/api` it must stay behind the proxy's
// authentication, and it is never cached. Feature off (no DATA_DIR) → 404, no store touched.
export const GET: RequestHandler = async (event) => {
	if (!shareEnabled(config.dataDir)) error(404, 'not found');
	// An unreadable store is a 500, not an empty list: links may well still exist.
	const records = await readShares(currentOwner(event)).catch(() => error(500, 'could not read'));
	const shares = records.map(({ token, name, created }) => ({
		name,
		url: shareUrl(token, event.url.origin),
		created
	}));
	return json({ shares }, { headers: { 'cache-control': 'private, no-store' } });
};
