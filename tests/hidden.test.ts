// The pure feed-filter behind the hide ("trash") control. Storage load/save is
// browser-only (localStorage) and untested here, mirroring prefs/seen; the pure
// filter is what the feed renders through, so that's what we guard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyHidden, saveHiddenRemote } from '../src/lib/stores/hidden';
import type { FeedItem } from '../src/lib/types';

function item(name: string): FeedItem {
	return { name, url: `/api/media/${name}`, size: 1, mtime: 1, type: 'video/mp4' };
}

const items = [item('a.mp4'), item('b.mp4'), item('c.mp4')];

// The feed shows its "not saved" message whenever this returns false (0.18.4).
describe('saveHiddenRemote', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('true when the server saved it; PUT hides, DELETE unhides', async () => {
		const fetch = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', fetch);
		expect(await saveHiddenRemote('a b.mp4', true)).toBe(true);
		expect(await saveHiddenRemote('a b.mp4', false)).toBe(true);
		expect(fetch.mock.calls).toEqual([
			['/api/hidden/a%20b.mp4', { method: 'PUT' }],
			['/api/hidden/a%20b.mp4', { method: 'DELETE' }]
		]);
	});

	it('false on an error response, which fetch does not reject on', async () => {
		vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));
		expect(await saveHiddenRemote('a.mp4', true)).toBe(false);
	});

	it('false when the network fails', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('offline');
		});
		expect(await saveHiddenRemote('a.mp4', true)).toBe(false);
	});
});

describe('applyHidden', () => {
	it('empty set returns the list unchanged (same reference)', () => {
		expect(applyHidden(items, new Set())).toBe(items);
	});

	it('drops hidden names, preserving order', () => {
		const out = applyHidden(items, new Set(['b.mp4']));
		expect(out.map((i) => i.name)).toEqual(['a.mp4', 'c.mp4']);
	});

	it('does not mutate the input', () => {
		applyHidden(items, new Set(['a.mp4']));
		expect(items.map((i) => i.name)).toEqual(['a.mp4', 'b.mp4', 'c.mp4']);
	});

	it('hiding everything yields an empty feed', () => {
		expect(applyHidden(items, new Set(['a.mp4', 'b.mp4', 'c.mp4']))).toEqual([]);
	});

	it('unknown hidden names are harmless', () => {
		const out = applyHidden(items, new Set(['ghost.mp4']));
		expect(out.map((i) => i.name)).toEqual(['a.mp4', 'b.mp4', 'c.mp4']);
	});
});
