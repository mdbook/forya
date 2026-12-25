// What the media route may serve at all (0.19.0): supported media types only, hidden files
// only when IGNORE_HIDDEN is off, and nothing whose real path leaves the media root. Driven
// THROUGH the routes. config reads env once at import, so each case stubs env and re-imports
// (the gating.test.ts pattern).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RequestHandler } from '@sveltejs/kit';

let base: string;
let videoDir: string;

beforeEach(async () => {
	base = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-limits-'));
	videoDir = path.join(base, 'library');
	await fsp.mkdir(videoDir);
	vi.stubEnv('VIDEO_DIR', videoDir);
	vi.stubEnv('DATA_DIR', path.join(base, 'data'));
	vi.resetModules();
});
afterEach(async () => {
	vi.unstubAllEnvs();
	vi.resetModules();
	await fsp.rm(base, { recursive: true, force: true });
});

async function writeAt(full: string) {
	await fsp.mkdir(path.dirname(full), { recursive: true });
	await fsp.writeFile(full, Buffer.alloc(10));
}

/** Call a route handler → its HTTP status, whether it returns a Response or throws error(). */
async function status(handler: unknown, name: string): Promise<number> {
	const url = new URL('http://localhost/');
	const event = { params: { name }, url, request: new Request(url) };
	try {
		const res = await (handler as RequestHandler)(
			event as unknown as Parameters<RequestHandler>[0]
		);
		await res.arrayBuffer(); // drain, so the file is closed before the cleanup
		return res.status;
	} catch (e) {
		return (e as { status?: number }).status ?? 500;
	}
}

async function media(name: string) {
	const { GET, HEAD } = await import('../src/routes/api/media/[name]/+server');
	const get = await status(GET, name);
	expect(await status(HEAD, name)).toBe(get); // HEAD mirrors GET
	return get;
}
const mint = async (name: string) =>
	status((await import('../src/routes/api/share/[name]/+server')).GET, name);

describe('real path stays inside the real media root', () => {
	it.each([
		['videos', 'clip.mp4', 'clip.mp4'],
		['galleries', '7_01.jpg', '7_01.jpg'],
		['galleries/7', '01.jpg', '7_01.jpg']
	])('a linked %s/ folder pointing outside → 404', async (sub, file, name) => {
		const outside = path.join(base, 'outside');
		await writeAt(path.join(outside, file));
		const link = path.join(videoDir, sub);
		await fsp.mkdir(path.dirname(link), { recursive: true });
		await fsp.symlink(outside, link);
		expect(await media(name)).toBe(404);
	});

	it('a sibling folder that shares the root as a name prefix is still outside', async () => {
		await writeAt(path.join(base, 'library-private', 'clip.mp4'));
		await fsp.symlink(path.join(base, 'library-private'), path.join(videoDir, 'videos'));
		expect(await media('clip.mp4')).toBe(404);
	});

	it('real subfolders are served, also when the media root itself is a link', async () => {
		await writeAt(path.join(videoDir, 'videos', 'clip.mp4'));
		await writeAt(path.join(videoDir, 'galleries', '7', '01.jpg'));
		expect(await media('clip.mp4')).toBe(200);
		const rootLink = path.join(base, 'root-link');
		await fsp.symlink(videoDir, rootLink);
		vi.stubEnv('VIDEO_DIR', rootLink);
		vi.resetModules();
		expect(await media('clip.mp4')).toBe(200);
		expect(await media('7_01.jpg')).toBe(200);
	});
});

describe('supported media types and hidden files', () => {
	it.each(['note.txt', 'noextension', 'clip.mp4.partial', '.hidden.mp4', '.hidden.jpg'])(
		'%s exists but is neither served nor shared → 404',
		async (name) => {
			await writeAt(path.join(videoDir, name));
			expect(await media(name)).toBe(404);
			// A bare id is a valid gallery share, so only its bytes are refused.
			if (name !== 'noextension') expect(await mint(name)).toBe(404);
		}
	);

	it.each(['clip.mp4', 'CLIP.MOV', '7_01.jpg', '7.m4a', 'abc.gif'])(
		'%s is still served and shareable',
		async (name) => {
			await writeAt(path.join(videoDir, name));
			expect(await media(name)).toBe(200);
			expect(await mint(name)).toBe(200);
		}
	);

	it('a gallery is shareable by its bare id', async () => {
		expect(await mint('700')).toBe(200);
	});

	it('IGNORE_HIDDEN=false serves a hidden clip, but still no unsupported type', async () => {
		vi.stubEnv('IGNORE_HIDDEN', 'false');
		vi.resetModules();
		await writeAt(path.join(videoDir, '.hidden.mp4'));
		await writeAt(path.join(videoDir, '.secret.txt'));
		expect(await media('.hidden.mp4')).toBe(200);
		expect(await mint('.hidden.mp4')).toBe(200);
		expect(await media('.secret.txt')).toBe(404);
	});

	it('a link minted for an unsupported file before 0.19.0 no longer opens', async () => {
		await writeAt(path.join(videoDir, 'note.txt'));
		const token = await (await import('../src/lib/server/share')).mintShare('note.txt');
		for (const load of [
			() => import('../src/routes/share/[token]/+server'),
			() => import('../src/routes/share/[token]/media/+server')
		]) {
			const { GET } = await load();
			const url = new URL('http://localhost/');
			const event = { params: { token }, url, request: new Request(url) };
			await expect(
				(async () => (GET as unknown as RequestHandler)(event as never))()
			).rejects.toMatchObject({ status: 404 });
		}
	});
});
