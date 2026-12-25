// The DATA_DIR stores must never lose saved data (0.18.4). Favorites, hidden items and share
// links share one contract, so every case runs against all three THROUGH the API routes: only
// a missing file is empty; a damaged or unreadable file refuses writes and stays untouched.
// config reads env once at import, so each case stubs env and re-imports (the gating.test.ts
// pattern).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RequestHandler } from '@sveltejs/kit';

let dataDir: string;
let videoDir: string;

beforeEach(async () => {
	dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-store-data-'));
	videoDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-store-vids-'));
	vi.stubEnv('DATA_DIR', dataDir);
	vi.stubEnv('VIDEO_DIR', videoDir);
	vi.resetModules();
});
afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.resetModules();
	await fsp.rm(dataDir, { recursive: true, force: true });
	await fsp.rm(videoDir, { recursive: true, force: true });
});

/** Call a route handler → its HTTP status, whether it returns a Response or throws error(). */
async function status(handler: unknown, name = ''): Promise<number> {
	const url = new URL('http://localhost/');
	const event = { params: { name }, url, request: new Request(url) };
	try {
		const res = await (handler as RequestHandler)(
			event as unknown as Parameters<RequestHandler>[0]
		);
		return res.status;
	} catch (e) {
		return (e as { status?: number }).status ?? 500; // SvelteKit answers 500 for a plain throw
	}
}

const stores = [
	{
		file: 'starred.json',
		save: async (name: string) =>
			status((await import('../src/routes/api/starred/[name]/+server')).PUT, name),
		names: async () => (await import('../src/lib/server/starred')).readStarred()
	},
	{
		file: 'hidden.json',
		save: async (name: string) =>
			status((await import('../src/routes/api/hidden/[name]/+server')).PUT, name),
		names: async () => (await import('../src/lib/server/hidden')).readHidden()
	},
	{
		file: 'share.json',
		save: async (name: string) =>
			status((await import('../src/routes/api/share/[name]/+server')).GET, name),
		names: async () =>
			(await (await import('../src/lib/server/share')).readShares()).map((r) => r.name)
	}
];

describe.each(stores)('$file: unreadable is never overwritten', ({ file, save, names }) => {
	it('a missing file starts empty and accepts a write', async () => {
		expect(await names()).toEqual([]);
		expect(await save('a.mp4')).toBe(200);
		expect(await names()).toEqual(['a.mp4']);
	});

	it.each([
		['truncated JSON', '{"version":1,"starred":["keep.mp4"'],
		['an empty file', ''],
		['valid JSON of the wrong shape', '{"version":1}'],
		['a JSON null', 'null']
	])('%s → the write gets a 5xx and the file keeps its bytes', async (_label, damaged) => {
		const full = path.join(dataDir, file);
		await fsp.writeFile(full, damaged);
		expect(await save('new.mp4')).toBeGreaterThanOrEqual(500);
		expect(await fsp.readFile(full, 'utf8')).toBe(damaged);
		expect(await fsp.readdir(dataDir)).toEqual([file]); // no stray temp file either
	});

	it('a read error other than "missing" refuses the write, then recovers', async () => {
		expect(await save('keep.mp4')).toBe(200);
		const before = await fsp.readFile(path.join(dataDir, file), 'utf8');
		vi.resetModules(); // a fresh process: nothing cached

		const realReadFile = fsp.readFile.bind(fsp) as (...a: unknown[]) => Promise<unknown>;
		const spy = vi.spyOn(fsp, 'readFile').mockImplementation((async (...args: unknown[]) => {
			// Only the store file fails; the module loader may read through fs too.
			if (String(args[0]).endsWith(file)) throw Object.assign(new Error('EIO'), { code: 'EIO' });
			return realReadFile(...args);
		}) as typeof fsp.readFile);
		expect(await save('new.mp4')).toBeGreaterThanOrEqual(500);
		spy.mockRestore();
		expect(await fsp.readFile(path.join(dataDir, file), 'utf8')).toBe(before);

		// The failure was not cached as an empty store: the next write keeps the old entry.
		expect(await save('new.mp4')).toBe(200);
		expect((await names()).sort()).toEqual(['keep.mp4', 'new.mp4']);
	});
});

describe.each(stores)('$file: a failed save is reported', ({ file, save, names }) => {
	// Spied rather than chmod'ed: CI may run as root, which ignores directory modes.
	it.each(['mkdir', 'writeFile', 'rename'] as const)(
		'unwritable DATA_DIR (%s fails) → 5xx, memory matches disk, a later save works',
		async (op) => {
			expect(await save('keep.mp4')).toBe(200);
			const before = await fsp.readFile(path.join(dataDir, file), 'utf8');

			const denied = Object.assign(new Error('EACCES'), { code: 'EACCES' });
			const spy = vi.spyOn(fsp, op).mockRejectedValue(denied);
			expect(await save('lost.mp4')).toBeGreaterThanOrEqual(500);
			spy.mockRestore();

			expect(await names()).toEqual(['keep.mp4']); // the cache did not advance
			expect(await fsp.readFile(path.join(dataDir, file), 'utf8')).toBe(before);
			expect(await fsp.readdir(dataDir)).toEqual([file]); // no stray temp file

			expect(await save('later.mp4')).toBe(200); // the queue is not wedged
			expect((await names()).sort()).toEqual(['keep.mp4', 'later.mp4']);
		}
	);

	it('a DATA_DIR that can never be written → 5xx', async () => {
		const blocker = path.join(videoDir, 'a-file');
		await fsp.writeFile(blocker, '');
		vi.stubEnv('DATA_DIR', path.join(blocker, 'data')); // its parent is a file, not a dir
		vi.resetModules();
		expect(await save('a.mp4')).toBeGreaterThanOrEqual(500);
	});
});

it('every page still loads while all three stores are damaged', async () => {
	for (const { file } of stores) await fsp.writeFile(path.join(dataDir, file), '{ damaged');
	await fsp.writeFile(path.join(videoDir, 'clip.mp4'), '');
	await (await import('../src/lib/server/videos')).scanVideos(); // a warm manifest
	const { warmHidden } = await import('../src/lib/server/hidden');
	await warmHidden().catch(() => {}); // the boot warm, contained as in hooks.server.ts

	type Page = { items: { name: string }[]; starred: string[] };
	const home = (await import('../src/routes/+page.server')).load as unknown;
	const page = await (home as () => Promise<Page>)();
	expect(page.items.map((i) => i.name)).toEqual(['clip.mp4']);
	expect(page.starred).toEqual([]);

	const liked = (await import('../src/routes/liked/+page.server')).load as unknown;
	expect((await (liked as () => Promise<Page>)()).items).toEqual([]);

	const { GET } = await import('../src/routes/api/feed/+server');
	expect(await status(GET)).toBe(200);
});

it('share.json: a failed revoke rejects and the link keeps working', async () => {
	const { mintShare, resolveShare, revokeShare } = await import('../src/lib/server/share');
	const token = await mintShare('a.mp4');
	const spy = vi.spyOn(fsp, 'writeFile').mockRejectedValue(new Error('EACCES'));
	await expect(revokeShare(token)).rejects.toThrow();
	spy.mockRestore();
	expect((await resolveShare(token))?.name).toBe('a.mp4');
});

it.each(['starred', 'hidden'])('GET /api/%s on a damaged store → 5xx, not empty', async (kind) => {
	await fsp.writeFile(path.join(dataDir, `${kind}.json`), '{ damaged');
	const { GET } =
		kind === 'starred'
			? await import('../src/routes/api/starred/+server')
			: await import('../src/routes/api/hidden/+server');
	expect(await status(GET)).toBeGreaterThanOrEqual(500);
});
