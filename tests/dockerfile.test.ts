import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
// The public copy comes without this file.
const ciFile = new URL('../.gitlab-ci.yml', import.meta.url);

// Source-policy guards, not a substitute for building/scanning the resulting image.
describe('Dockerfile security floors (CVE-2026-111497)', () => {
	it('uses supported, patched Node in both build and runtime stages', () => {
		const images = [...dockerfile.matchAll(/^FROM (\S+)/gm)].map((match) => match[1]);
		expect(images).toHaveLength(2);
		for (const image of images) {
			const version = /^node:(22|24)\.(\d+)\.(\d+)-alpine\b/.exec(image);
			expect(version, image).not.toBeNull();
			const [, major, minor, patch] = version!;
			const [minMinor, minPatch] = major === '22' ? [23, 4] : [22, 1];
			expect(
				Number(minor) > minMinor || (Number(minor) === minMinor && Number(patch) >= minPatch)
			).toBe(true);
		}
	});

	it.skipIf(!existsSync(ciFile))('CI runs the checks on the Node image that ships', () => {
		const ci = readFileSync(ciFile, 'utf8');
		const ciImages = [...ci.matchAll(/^\s+image: (node:\S+)/gm)].map((match) => match[1]);
		const [shipped] = [...dockerfile.matchAll(/^FROM (node:\S+)/gm)].map((match) => match[1]);
		expect(ciImages).toEqual([shipped]);
	});

	it('requires and upgrades patched system Brotli in the runtime stage', () => {
		const runtime = dockerfile.split(/^FROM /m).at(-1)!;
		expect(runtime).toMatch(/^RUN apk add\b[^\n]*--upgrade\b[^\n]*'brotli-libs>=1\.2\.1-r0'/m);
	});

	it('upgrades Alpine packages and removes npm and corepack in the runtime stage (0.19.1)', () => {
		const runtime = dockerfile.split(/^FROM /m).at(-1)!;
		expect(runtime).toMatch(/^RUN apk upgrade --no-cache\b/m);
		for (const tool of ['npm', 'corepack']) {
			expect(runtime).toContain(`/usr/local/lib/node_modules/${tool}`);
			expect(runtime).toContain(`/usr/local/bin/${tool}`);
		}
	});
});
