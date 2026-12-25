// Paging through the shuffled feed while the library changes (0.19.0): the page load, then
// /api/feed with the URLs the client builds. A hide, a removal or a new clip mid-session must
// not repeat or skip any other clip. config reads env once at import, so each case stubs env
// and re-imports (the gating.test.ts pattern).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RequestHandler } from '@sveltejs/kit';
import { feedPageUrl, isLastPage } from '../src/lib/paging';
import type { Feed } from '../src/lib/types';

const PAGE = 24;
const ALL = Array.from({ length: 80 }, (_, i) => `clip${String(i).padStart(2, '0')}.mp4`);

let dataDir: string;
let videoDir: string;

beforeEach(async () => {
	dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-paging-data-'));
	videoDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-paging-vids-'));
	for (const name of ALL) await fsp.writeFile(path.join(videoDir, name), '');
	vi.stubEnv('DATA_DIR', dataDir);
	vi.stubEnv('VIDEO_DIR', videoDir);
	vi.resetModules();
	await (await import('../src/lib/server/videos')).scanVideos();
});
afterEach(async () => {
	vi.unstubAllEnvs();
	vi.resetModules();
	await fsp.rm(dataDir, { recursive: true, force: true });
	await fsp.rm(videoDir, { recursive: true, force: true });
});

/** The server-rendered first page, as the browser gets it. */
async function firstPage() {
	const { load } = await import('../src/routes/+page.server');
	const page = await (load as unknown as () => Promise<Feed & { seed: number; total: number }>)();
	return { seed: page.seed, total: page.total, seen: page.items.map((i) => i.name) };
}

/** Load the rest the way Feed.svelte does, WITHOUT its dedupe, so a repeat would show. */
async function loadRest(seed: number, seen: string[]) {
	const { GET } = await import('../src/routes/api/feed/+server');
	for (let requests = 0; requests < 20; requests++) {
		const url = new URL(feedPageUrl(seed, seen.at(-1), PAGE), 'http://localhost');
		const res = await (GET as unknown as RequestHandler)({
			url
		} as unknown as Parameters<RequestHandler>[0]);
		const page = (await res.json()) as Feed;
		seen.push(...page.items.map((i) => i.name));
		if (isLastPage(page, PAGE)) return;
	}
	throw new Error('paging never reached the end');
}

/** Change the library on disk, then rescan it. */
async function rescan() {
	const bump = new Date(Date.now() + 10_000);
	await fsp.utimes(videoDir, bump, bump);
	await (await import('../src/lib/server/videos')).scanVideos();
}

describe('paging while the library changes', () => {
	it('an unchanged library: every clip once', async () => {
		const { seed, total, seen } = await firstPage();
		expect(total).toBe(ALL.length);
		expect(seen).toHaveLength(PAGE);
		await loadRest(seed, seen);
		expect(seen.slice().sort()).toEqual(ALL);
	});

	it.each([
		['an earlier clip', 3],
		['the cursor clip itself', PAGE - 1]
	])('after hiding %s: every remaining clip once', async (_label, index) => {
		const { seed, seen } = await firstPage();
		const { setHidden } = await import('../src/lib/server/hidden');
		await setHidden(seen[index], true);
		await loadRest(seed, seen);
		// The hidden one was already loaded before the hide; all the others follow exactly once.
		expect(seen.slice().sort()).toEqual(ALL);
	});

	it('after hiding a clip that was not loaded yet: it never shows, the rest do once', async () => {
		const { seed, seen } = await firstPage();
		const gone = ALL.find((n) => !seen.includes(n))!;
		const { setHidden } = await import('../src/lib/server/hidden');
		await setHidden(gone, true);
		await loadRest(seed, seen);
		expect(seen.slice().sort()).toEqual(ALL.filter((n) => n !== gone));
	});

	it('after a clip is removed and another added: no other clip repeats or goes missing', async () => {
		const { seed, seen } = await firstPage();
		await fsp.rm(path.join(videoDir, seen[0]));
		await fsp.writeFile(path.join(videoDir, 'added.mp4'), '');
		await rescan();
		await loadRest(seed, seen);
		// The new clip may sort before the cursor (then it waits for the next load) or after it.
		expect(seen.filter((n) => n !== 'added.mp4').sort()).toEqual(ALL);
		expect(seen.filter((n) => n === 'added.mp4').length).toBeLessThanOrEqual(1);
	});
});

describe('feedPageUrl / isLastPage (pure)', () => {
	it('encodes the cursor and leaves it out when nothing is loaded', () => {
		expect(feedPageUrl(5, 'a b&c.mp4', 24)).toBe(
			'/api/feed?shuffle=1&seed=5&after=a%20b%26c.mp4&limit=24'
		);
		expect(feedPageUrl(5, undefined, 24)).toBe('/api/feed?shuffle=1&seed=5&limit=24');
	});

	it('a short page ends the feed, but not while the server is still warming up', () => {
		expect(isLastPage({ items: [] }, 24)).toBe(true);
		expect(isLastPage({ items: [], warming: true }, 24)).toBe(false);
	});
});
