import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { config } from '$lib/server/config';
import { isShareable } from '$lib/server/videos';
import { shareEnabled, shareUrl, mintShare, readShares, revokeShare } from '$lib/server/share';
import { currentOwner } from '$lib/server/owner';

// GET /api/share/<name> → { token, url }. AUTHED — stays behind the hub forward-auth like
// all of `/api` (only `/share/*` is bypassed). Mints (or reuses, dedup'd) a stored capability
// token for the clip and returns its public share URL. Order is load-bearing (review #967):
// `isShareable(name)` FIRST (mintShare does ZERO validation; this holds the `safeMediaPath`
// guard plus supported media types only, 0.19.0), then mint under the request's owner
// (`__shared__` today via the seam). Feature off (no DATA_DIR) → 404, no store touched.
export const GET: RequestHandler = async (event) => {
	if (!shareEnabled(config.dataDir)) error(404, 'not found');
	const name = event.params.name;
	if (!isShareable(name)) error(404, 'not found');

	// 0.18.4: an unreadable store or a failed save is a 500, never a link that dies on restart.
	const token = await mintShare(name, currentOwner(event)).catch(() =>
		error(500, 'could not save')
	);
	if (!token) error(404, 'not found'); // defensive: disabled between the gate and the write

	// The client only calls this when `settings.shareBase` is set, so the public base is
	// normally present; otherwise the URL uses the request origin (LAN fallback).
	return json(
		{ token, url: shareUrl(token, event.url.origin) },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};

// DELETE /api/share/<name> → { name, revoked } (0.19.0). Revokes the clip's link: it 404s from
// the next request on, and sharing the clip again mints a different one. Idempotent, so a
// retry is safe: `revoked` is false when there was no link. The name is only compared with
// stored records, never used as a path, so links to since-deleted or no longer supported files
// can be revoked too. An unreadable store or a failed save is a 500: the link may still work.
export const DELETE: RequestHandler = async (event) => {
	if (!shareEnabled(config.dataDir)) error(404, 'not found');
	const name = event.params.name;
	let revoked = false;
	try {
		for (const record of await readShares(currentOwner(event))) {
			if (record.name === name) revoked = (await revokeShare(record.token)) || revoked;
		}
	} catch {
		error(500, 'could not save'); // never report a link as revoked when it is not
	}
	return json({ name, revoked });
};
