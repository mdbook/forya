import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadControlsCollapsed, saveControlsCollapsed } from '../src/lib/stores/prefs';

const environment = vi.hoisted(() => ({ browser: true }));
vi.mock('$app/environment', () => ({
	get browser() {
		return environment.browser;
	}
}));

describe('viewer controls session preference', () => {
	let entries: Map<string, string>;
	let storage: Pick<Storage, 'getItem' | 'setItem'>;

	beforeEach(() => {
		environment.browser = true;
		entries = new Map();
		storage = {
			getItem: vi.fn((key: string) => entries.get(key) ?? null),
			setItem: vi.fn((key: string, value: string) => {
				entries.set(key, value);
			})
		};
		vi.stubGlobal('sessionStorage', storage);
		// The choice must not leak into persistent preferences for future sessions.
		vi.stubGlobal('localStorage', {
			getItem: () => {
				throw new Error('must not read localStorage');
			},
			setItem: () => {
				throw new Error('must not write localStorage');
			}
		});
	});

	afterEach(() => vi.unstubAllGlobals());

	it('starts expanded in a new session', () => {
		expect(loadControlsCollapsed('feed')).toBe(false);
	});

	it('restores collapse across remounts/reloads and saves expansion too', () => {
		saveControlsCollapsed('feed', true);
		expect(loadControlsCollapsed('feed')).toBe(true);
		saveControlsCollapsed('feed', false);
		expect(loadControlsCollapsed('feed')).toBe(false);
	});

	it('keeps different feeds independent', () => {
		saveControlsCollapsed('first', true);
		expect(loadControlsCollapsed('second')).toBe(false);
		saveControlsCollapsed('second', false);
		expect(loadControlsCollapsed('first')).toBe(true);
	});

	it('does not carry the choice to a fresh storage session', () => {
		saveControlsCollapsed('feed', true);
		entries.clear();
		expect(loadControlsCollapsed('feed')).toBe(false);
	});

	it('treats malformed stored values as expanded', () => {
		saveControlsCollapsed('feed', true);
		for (const key of entries.keys()) entries.set(key, 'invalid');
		expect(loadControlsCollapsed('feed')).toBe(false);
	});

	it('falls back safely when reading or writing storage is blocked', () => {
		vi.mocked(storage.getItem).mockImplementation(() => {
			throw new Error('storage blocked');
		});
		vi.mocked(storage.setItem).mockImplementation(() => {
			throw new Error('storage blocked');
		});
		expect(loadControlsCollapsed('feed')).toBe(false);
		expect(() => saveControlsCollapsed('feed', true)).not.toThrow();
	});

	it('never touches browser storage during SSR', () => {
		environment.browser = false;
		expect(loadControlsCollapsed('feed')).toBe(false);
		saveControlsCollapsed('feed', true);
		expect(storage.getItem).not.toHaveBeenCalled();
		expect(storage.setItem).not.toHaveBeenCalled();
	});
});
