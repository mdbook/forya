// Share ROUTE wrappers (0.8.4). In the test env `DATA_DIR` is unset → `config.dataDir === ''`
// → the share feature is OFF. These assert the load-bearing FEATURE-OFF invariant: the unauth
// `/share/*` surface (and the authed mint) HARD-404 when disabled — uniform, no oracle, no
// store touched. The second half turns sharing ON (0.19.0): stubbed env + re-imported routes,
// from minting a link through opening, listing and revoking it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RequestHandler } from '@sveltejs/kit';

function ev(params: Record<string, string>, headers: Record<string, string> = {}) {
	return {
		params,
		url: new URL('http://localhost/'),
		request: new Request('http://localhost/', { headers })
	} as unknown as Parameters<RequestHandler>[0];
}

describe('share routes — feature OFF (no DATA_DIR) → uniform 404, store untouched', () => {
	it('mint GET /api/share/<name> → 404 (authed surface, gated on shareEnabled)', async () => {
		const { GET } = await import('../src/routes/api/share/[name]/+server');
		await expect((GET as RequestHandler)(ev({ name: 'clip.mp4' }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('player GET /share/<token> → 404 (unauth; resolve null → uniform 404)', async () => {
		const { GET } = await import('../src/routes/share/[token]/+server');
		await expect((GET as RequestHandler)(ev({ token: 'any-token' }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('bytes GET|HEAD /share/<token>/media → 404 (unauth; resolve null → uniform 404)', async () => {
		const mod = await import('../src/routes/share/[token]/media/+server');
		await expect((mod.GET as RequestHandler)(ev({ token: 'any-token' }))).rejects.toMatchObject({
			status: 404
		});
		await expect((mod.HEAD as RequestHandler)(ev({ token: 'any-token' }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('poster GET /share/<token>/poster → 404 (unauth og:image; resolve null → uniform 404)', async () => {
		const { GET } = await import('../src/routes/share/[token]/poster/+server');
		await expect((GET as RequestHandler)(ev({ token: 'any-token' }))).rejects.toMatchObject({
			status: 404
		});
	});

	it('bytes with a malicious ?f=<frame> still 404 when disabled (the gallery-frame param is no bypass)', async () => {
		const mod = await import('../src/routes/share/[token]/media/+server');
		const event = {
			params: { token: 'any-token' },
			url: new URL('http://localhost/?f=' + encodeURIComponent('../../etc/passwd')),
			request: new Request('http://localhost/')
		} as unknown as Parameters<RequestHandler>[0];
		// resolveShare is null (feature off) → 404 BEFORE the gallery/frame branch → `?f` never
		// reaches serve(). (Enabled, `?f` is allowlisted to the token's OWN gallery frames.)
		await expect((mod.GET as RequestHandler)(event)).rejects.toMatchObject({ status: 404 });
	});

	it('list GET /api/share and revoke DELETE /api/share/<name> → 404 (0.19.0)', async () => {
		const { GET } = await import('../src/routes/api/share/+server');
		await expect((GET as RequestHandler)(ev({}))).rejects.toMatchObject({ status: 404 });
		const { DELETE } = await import('../src/routes/api/share/[name]/+server');
		await expect((DELETE as RequestHandler)(ev({ name: 'clip.mp4' }))).rejects.toMatchObject({
			status: 404
		});
	});
});

describe('share routes — feature ON (0.19.0)', () => {
	const BASE = 'https://share.example.com';
	let dataDir: string;
	let videoDir: string;

	beforeEach(async () => {
		dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-share-data-'));
		videoDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'forya-share-vids-'));
		await fsp.writeFile(path.join(videoDir, 'a.mp4'), 'aaaa');
		await fsp.writeFile(path.join(videoDir, 'b.mp4'), 'bbbb');
		await fsp.writeFile(path.join(videoDir, '7_01.jpg'), 'one');
		await fsp.writeFile(path.join(videoDir, '7_02.jpg'), 'two');
		await fsp.writeFile(path.join(videoDir, '8_01.jpg'), 'other');
		vi.stubEnv('DATA_DIR', dataDir);
		vi.stubEnv('VIDEO_DIR', videoDir);
		vi.stubEnv('PUBLIC_SHARE_BASE', `${BASE}/`);
		vi.resetModules();
		await (await import('../src/lib/server/videos')).scanVideos(); // a warm manifest
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		vi.resetModules();
		await fsp.rm(dataDir, { recursive: true, force: true });
		await fsp.rm(videoDir, { recursive: true, force: true });
	});

	async function mint(name: string): Promise<{ token: string; url: string }> {
		const { GET } = await import('../src/routes/api/share/[name]/+server');
		return (await (GET as RequestHandler)(ev({ name }))).json();
	}
	async function list(): Promise<{ name: string; url: string; created: number }[]> {
		const { GET } = await import('../src/routes/api/share/+server');
		const res = await (GET as RequestHandler)(ev({}));
		expect(res.headers.get('cache-control')).toBe('private, no-store');
		return (await res.json()).shares;
	}
	async function revoke(name: string): Promise<{ name: string; revoked: boolean }> {
		const { DELETE } = await import('../src/routes/api/share/[name]/+server');
		return (await (DELETE as RequestHandler)(ev({ name }))).json();
	}
	async function openPage(token: string): Promise<Response> {
		const { GET } = await import('../src/routes/share/[token]/+server');
		return (GET as RequestHandler)(ev({ token }));
	}
	async function openMedia(token: string, frame?: string): Promise<Response> {
		const { GET } = await import('../src/routes/share/[token]/media/+server');
		const event = ev({ token }) as { url: URL };
		if (frame) event.url.searchParams.set('f', frame);
		return (GET as RequestHandler)(event as Parameters<RequestHandler>[0]);
	}

	it('a minted link opens the player and its bytes', async () => {
		const { token, url } = await mint('a.mp4');
		expect(url).toBe(`${BASE}/share/${token}`);
		const page = await openPage(token);
		expect(page.status).toBe(200);
		const html = await page.text();
		expect(html).toContain('<title>forya: shared clip</title>');
		expect(html).toContain(`/share/${token}/media`);
		const media = await openMedia(token);
		expect(media.status).toBe(200);
		expect(await media.text()).toBe('aaaa');
	});

	it('a gallery link serves its own frames and no others', async () => {
		const { token } = await mint('7');
		expect(await (await openPage(token)).text()).toContain('7_02.jpg');
		expect(await (await openMedia(token)).text()).toBe('one'); // the cover
		expect(await (await openMedia(token, '7_02.jpg')).text()).toBe('two');
		await expect(openMedia(token, '8_01.jpg')).rejects.toMatchObject({ status: 404 });
	});

	it('lists every link with its URL', async () => {
		expect(await list()).toEqual([]);
		const a = await mint('a.mp4');
		const gallery = await mint('7');
		const shares = await list();
		const urls = Object.fromEntries(shares.map((s) => [s.name, s.url]));
		expect(urls).toEqual({ 'a.mp4': a.url, '7': gallery.url });
		expect(shares.every((s) => s.created > 0)).toBe(true);
	});

	it('revoke closes that link only, and sharing again gives a new one', async () => {
		const a = await mint('a.mp4');
		const b = await mint('b.mp4');
		expect(await revoke('a.mp4')).toEqual({ name: 'a.mp4', revoked: true });
		await expect(openPage(a.token)).rejects.toMatchObject({ status: 404 });
		await expect(openMedia(a.token)).rejects.toMatchObject({ status: 404 });
		expect(await (await openMedia(b.token)).text()).toBe('bbbb');
		expect((await list()).map((s) => s.name)).toEqual(['b.mp4']);
		expect(await revoke('a.mp4')).toEqual({ name: 'a.mp4', revoked: false }); // retry-safe
		expect((await mint('a.mp4')).token).not.toBe(a.token);
	});

	it('a link whose clip was deleted can still be revoked', async () => {
		await mint('a.mp4');
		await fsp.rm(path.join(videoDir, 'a.mp4'));
		expect((await revoke('a.mp4')).revoked).toBe(true);
	});

	it('a failed revoke is a 500 and the link keeps working', async () => {
		const { token } = await mint('a.mp4');
		const spy = vi.spyOn(fsp, 'writeFile').mockRejectedValue(new Error('EACCES'));
		await expect(revoke('a.mp4')).rejects.toMatchObject({ status: 500 });
		spy.mockRestore();
		expect(await (await openMedia(token)).text()).toBe('aaaa');
	});

	it('a damaged store: listing is a 500, not an empty list', async () => {
		await fsp.writeFile(path.join(dataDir, 'share.json'), '{ damaged');
		await expect(list()).rejects.toMatchObject({ status: 500 });
	});
});
