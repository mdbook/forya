import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import ActionRail from '../src/lib/components/ActionRail.svelte';

const props = {
	collapsed: false,
	oncollapse: vi.fn(),
	muted: true,
	volume: 1,
	showVolume: true,
	autoAdvance: false,
	allowHide: true,
	infoOpen: true,
	showStarred: true,
	starred: false,
	onmute: vi.fn(),
	onvolume: vi.fn(),
	onautoadvance: vi.fn(),
	onstar: vi.fn(),
	onshare: vi.fn(),
	onsave: vi.fn(),
	oninfo: vi.fn(),
	onhide: vi.fn()
};

describe('collapsible action rail', () => {
	it('adds the collapse toggle after all existing actions', () => {
		const { body } = render(ActionRail, { props });
		expect(body.match(/<button\b/g)).toHaveLength(8);
		expect(body).toContain('aria-label="Hide viewer controls"');
		expect(body).toContain('aria-expanded="true"');
		expect(body.indexOf('Hide viewer controls')).toBeGreaterThan(
			body.indexOf('Hide this video from the feed')
		);
	});

	it('leaves only a native restore button, with no hidden actions in the tab order', () => {
		const { body } = render(ActionRail, { props: { ...props, collapsed: true } });
		expect(body.match(/<button\b/g)).toHaveLength(1);
		expect(body).toContain('aria-label="Show viewer controls"');
		expect(body).toContain('aria-expanded="false"');
		expect(body).not.toContain('<input');
		expect(body).not.toContain('Toggle video info');
		expect(body).not.toContain('Unmute');
	});

	it('restores all actions with their existing state', () => {
		const { body } = render(ActionRail, {
			props: { ...props, muted: false, autoAdvance: true, starred: true }
		});
		expect(body.match(/<button\b/g)).toHaveLength(8);
		expect(body).toContain('aria-label="Mute"');
		expect(body).toContain('aria-label="Remove from favorites"');
		expect(body).toContain('aria-label="Autoplay next is on"');
		expect(body).toContain('aria-label="Volume"');
	});
});
