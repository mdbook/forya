// Cursor paging for the lazy-loaded feed (0.19.0). Pure and client-safe, so the Feed's
// paging can be tested against the real /api/feed route without a browser.
import type { Feed } from '$lib/types';

/** The next page of the shuffled feed: up to `limit` items after the one named `after`. */
export function feedPageUrl(seed: number, after: string | undefined, limit: number): string {
	const cursor = after === undefined ? '' : `&after=${encodeURIComponent(after)}`;
	return `/api/feed?shuffle=1&seed=${seed}${cursor}&limit=${limit}`;
}

/** Was this the end of the feed? A short page is, unless the server is still warming up after
 *  a restart: it answers with an empty list then, and the page must be asked for again. */
export function isLastPage(page: Pick<Feed, 'items' | 'warming'>, limit: number): boolean {
	return !page.warming && page.items.length < limit;
}
