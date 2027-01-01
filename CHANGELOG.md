# Changelog

All notable changes to this project are documented here. Versions follow
[Semantic Versioning](https://semver.org/). `package.json` `version` is
canonical and `VERSION` mirrors it; bump both in the same commit.

## 0.19.2: Clearer docs, PRELOAD_BEHIND removed

- The README and troubleshooting now say which folders are scanned and how photos must be
  named. Clips in other subfolders and photos like `IMG_1234.jpg` are skipped, as before.
- `PRELOAD_BEHIND` is gone. It had no effect, so nothing changes if you still set it.
- `PRELOAD_AHEAD`, `MAX_COVER_CROP`, `?debug` and how to unhide a clip are described correctly.
- Titles of public share pages use a colon: "forya: shared clip".

## 0.19.1: Patched runtime image without npm

- The image build upgrades the base image's Alpine packages, which picks up the fixed busybox.
- npm, npx and corepack are no longer in the runtime image. The server never used them, and
  npm bundles its own copy of `tar`, which had known vulnerabilities.

## 0.19.0: Subfolder scanning, serving limits, revocable share links

- Files added to or removed from `videos/`, `galleries/` or `galleries/<id>/` now show up
  without a restart. Before, only changes in the top folder triggered a rescan.
- A file name such as `constructor_01.jpg` no longer breaks the scan, and a failed scan can
  no longer stop the server.
- Only supported media types are served and shared. Hidden files return a 404 while
  `IGNORE_HIDDEN` is on, and share links made earlier for other files stop working.
- Files reached through a linked folder that leads out of the media folder return a 404.
- Clips in `videos/` get posters, in the feed and on share links.
- The feed order stays stable when a clip is added, removed or hidden while you scroll, so
  no other clip repeats or goes missing. `/api/feed` accepts `after=<name>` to continue after
  an item. The order for a given `seed` differs from earlier versions.
- `GET /api/share` lists share links and `DELETE /api/share/<name>` revokes one. The install
  guide explains which path a proxy must exempt for public links.
- Updated SvelteKit to 2.70.4 and Node to 24.24.0, both security releases. CI runs the checks
  on the same Node image that ships.

## 0.18.4: Stop losing saved favorites, hidden items and share links

- A damaged or unreadable `starred.json`, `hidden.json` or `share.json` is no longer treated
  as empty, so the next save can't replace it. The file stays untouched and writes return a
  500 until it can be read again. A missing file still starts empty.
- A failed save now returns a 500 instead of reporting success, and the in-memory copy only
  changes once the save is on disk.
- `GET /api/starred` and `GET /api/hidden` return a 500 when their store is unreadable. The
  feed and favorites pages still load, without the marks they can't read.
- The feed shows "Hide not saved" when a hide could not be saved on the server.

## 0.18.3: Collapsible viewer controls

- Add a keyboard-accessible collapse chevron for the right-side viewer controls and info
  panel. The restore button stays visible, and the choice lasts for the tab's session per
  feed, across reloads and navigation to favorites.

## 0.18.2 - Gallery auto scroll

Gallery image cycling now respects the **Autoplay next** setting. With auto scroll
off, images advance only through manual navigation. Auto scroll on keeps the
existing image and next-post dwell timings.

## 0.18.1 — Patched Node and Brotli

Both Docker build stages now use supported Node 24.22.1 to address CVE-2026-111497
in Node's bundled Brotli. The runtime also requires Alpine `brotli-libs>=1.2.1-r0`,
upgrading an older installed library and failing the build if no patched package
is available. The image still runs as the non-root `node` user.

## 0.18.0 — Save to device (save-to-photos)

Adds a dedicated **Save** control to the action rail (#122) that saves the current media to the
viewer's own device — the standard TikTok "save" gesture. On iOS it shares the media as a **File**
(`navigator.share({ files })`), which surfaces the native **Save Image / Save Video** (Save-to-Photos)
option in the share sheet; the existing Share button is untouched and still shares a **link** for the
rich Open Graph preview (0.8.4). Both are now distinct controls, per the operator's confirmed intent.

Works for videos and image galleries: a gallery saves the **currently-visible frame** (ImageCarousel
now reports its active frame index up to the feed); "save every frame" is a deliberate later follow-up.

Feature-detects file-share via `navigator.canShare({ files })` and degrades gracefully where it is
unavailable (desktop, Firefox, insecure context) to a direct download of the fetched bytes, then to a
plain media link as a last resort. No backend/route changes and no new dependencies — it reuses the
existing `/api/media` byte-serving path.

The pure target-selection logic (video vs. gallery current frame, with an out-of-range fallback) lives
in `src/lib/save.ts` and is truth-tabled in `tests/save.test.ts`.

## 0.17.0 — volume slider (hover-reveal off the mute button)

A **volume slider** for playback level, revealed by hovering the mute button in the action
rail. Click still toggles mute exactly as before; the slider only scales the level, so the
iOS audio-bless path is untouched.

- **Hover-reveal, not a persistent control.** The slider sits flush above the mute button and
  fades in when the cursor is over either of them — no extra chrome on the feed at rest, and
  no reflow when it appears. It also reveals on keyboard focus, so it is not mouse-only.
- **It is hidden where it could not work.** iOS/iPadOS Safari makes `HTMLMediaElement.volume`
  read-only — assignments are silently ignored, because volume there belongs to the hardware
  buttons. Rather than show a control that does nothing, the app **probes** whether volume is
  settable (no UA sniffing, so it self-corrects if Safari ever changes) and omits the slider
  when it isn't. Touch devices without hover omit it too, since a hover-revealed control can't
  be opened by tapping.
- **The level persists** per feed in localStorage, alongside the existing info/autoplay
  preferences, and is applied to the whole video pool and the gallery soundtrack channel — so
  it survives scrolling, card recycling and reloads.
- Volume is deliberately independent of mute: dragging to zero silences without touching the
  mute state, and unmuting returns to the level you set.

## 0.16.0 — hold-to-speed (press the left third)

Press-and-hold the **left third** of a video and it plays fast; let go and it snaps back to
normal speed. The familiar TikTok/YouTube gesture, scoped to the left third so the centre and
right of the card stay free for other gestures.

- **2× is a default, not a decision.** The originating ticket asked for faster playback without
  naming a multiplier, so this ships the universal 2× and puts it behind a single exported
  constant (`HOLD_SPEED` in `src/lib/playback.ts`) — changing it is a two-line diff.
- Rides the card's existing full-bleed tap target rather than a new overlay, so it composes with
  tap-to-play/pause and double-tap-to-like. The release that ends a hold is swallowed, so holding
  never also pauses the video.
- Normal speed is restored on release, on touch-cancel, when the pointer leaves the card, and when
  the card unmounts mid-hold — and it restores the element that was actually sped up, so an
  auto-advance during a hold can't strand a pooled `<video>` at 2×.
- A drag that starts in the left third is treated as a feed scroll, not a hold (10px slop), and a
  press must outlive 200ms to count — so ordinary taps and scrolls are unaffected.
- Works with a mouse press-hold on desktop through the same pointer path.

## 0.15.1 — MIME closure test (test-only)

No runtime change. Adds `tests/mime-closure.test.ts`, pinning an invariant that 0.15.0's
`nosniff` header made load-bearing: every extension the scanner accepts must have a
`MIME_BY_EXT` entry. Without it, adding a container or frame format to the scanner and
forgetting the MIME table serves that media as `application/octet-stream` with sniffing
forbidden — it silently stops rendering, with no error and no failing test.

The test discovers the scanner's acceptance regexes from the source rather than restating
them, so it cannot drift from what it pins, and it is mutation-proven in both directions (a
new unmapped extension fails; a source dropped from its own list fails). Version bumped
because `version_guard` correctly refuses to republish an existing release tag.

## 0.15.0 — GIF pause, gallery autoscroll, crop cap + operator dial

Photo posts and GIFs stop being passive: a gallery now **cycles its own frames** on a timer,
feed-autoscroll can no longer skip past a gallery it has only shown the cover of, a **tap pauses
the whole post** (soundtrack, GIF animation and the cycle together), and how much of a clip may
be **cropped** is now a single operator dial instead of two hand-tuned constants.

- **Gallery auto-cycle**: the idle dwell steps through a gallery's frames and reaches the FEED
  only from the last one, so _"don't advance until the gallery has shown every image"_ holds **by
  construction** — no counter, no has-cycled flag. Frames cycle in manual mode too but stop on the
  last frame rather than looping. Single-image posts behave exactly as before.
- **GIF pause**: browsers expose no pause API for an animated GIF in `<img>`, so pausing overlays
  a canvas holding the on-screen frame, geometry-identical to the image it covers (same box, same
  fit class, natural-size draw). Freeze is exact; **resume jumps to the live position** — the only
  alternative is owning a GIF decoder. Letterboxed GIFs freeze their blurred surround too.
- **Pause trigger** widened to _has-audio OR has-gif_ — deliberately not every gallery, since a
  plain photo post has no on-screen affordance and would pause invisibly while silently halting
  autoscroll.
- **Crop cap**: the video/gallery split (`1.8` ≈ 44% crop / `1.4` ≈ 28%) collapses into ONE cap,
  `MAX_COVER_CROP`, default **0.10** — cover is chosen only while it crops ≤ the cap, and anything
  beyond letterboxes with a blurred bg-fill. Now **runtime-configurable** (`MAX_COVER_CROP` env,
  clamped `[0, 0.9]`): the ≤10%-crop vs full-bleed-9:16 tradeoff is a compose change plus a
  container cycle, **no rebuild**. A standard 9:16 clip needs ~0.18–0.24 to stay full-bleed
  depending on the device's own aspect; photos and squares letterbox either way.
- **Hardening**: `starred.ts` `loadSet` gets the compare-and-set guard `hidden.ts`/`share.ts`
  already carried (closes a cold-start race that could durably drop a just-marked favorite), and
  `X-Content-Type-Options: nosniff` is emitted on served media/poster bytes — including the
  **unauthenticated** `/share/<token>/*` surface.

HTTP Range, the directory scan and the `<video>` pool are untouched; the server surface is purely
additive (29 insertions, zero deletions).

## 0.14.0 — library layout: layout-agnostic reader

forya's directory scanner + media serving are now **layout-agnostic**: a feed can keep the flat
all-in-one-dir layout it has today, OR organize into typed subfolders (`videos/`, `galleries/<id>/`),
OR mix them — per item, indefinitely. Nothing has to move; re-organizing a library is optional and
operator-scheduled. (Operator-directed permanent-dual-layout milestone; design + gates on the
`library-layout` thread.)

- **Reads flat AND structured.** A gallery's frames are grouped by the bare post `<id>` whether they
  live flat in the root (`<id>_NN.<ext>`), loose under a `galleries/` subdir, or nested per-post in
  `galleries/<id>/NN.<ext>`; videos read from the root or a `videos/` subdir. The layout is
  auto-detected — a pure-flat feed pays **zero** extra scan cost (the 0.7.0 readdir-only cheap-scan is
  preserved), and there is no config knob.
- **Stable identity across layouts.** A frame's public name/URL is normalized to the flat form
  `<id>_NN.<ext>` regardless of where it physically lives, so a file moving flat↔nested keeps the same
  URL and the same starred/hidden/share key — **zero re-keying**. A video keeps its full-basename
  identity (`<id>.<ext>`), so a video and a same-`<id>` gallery stay two distinct items.
- **Range serving unchanged.** The media endpoint resolves a name to its physical location via a
  bounded, containment-checked probe (root → `galleries/` → nested → `videos/`), preserving the
  symlink reject and the HTTP Range contract byte-for-byte. Flat feeds resolve on the first probe.
- **No behavior change on existing feeds.** Every current feed is flat, so its output is byte-identical
  (device-verified on the best canary). Migrating a library to subfolders, and the fast-follows
  (content-sniff for extension drift; posters for nested videos), are separate operator-scheduled steps.

## 0.13.0 — reddit galleries (base36 ids, single-image posts, gif)

forya now reads **reddit** photo posts, not just TikTok's. A sibling ingester lays reddit saves
on disk under the same on-disk contract; this teaches forya's scanner to see them — with zero
frontend change (they render through the same carousel).

- **Base36 post ids**: a gallery frame's id can now contain letters (reddit uses base36 ids like
  `1ukez7v`), not just digits. TikTok's numeric galleries are unchanged — a numeric id is just a
  subset, so their grouping is byte-identical.
- **Single-image posts**: a bare `<id>.<ext>` image (reddit's most common shape — one photo, no
  carousel) now shows as a single-frame gallery, reusing the existing carousel (no nav chrome for
  a lone image). Previously a bare image was dropped.
- **Animated gif**: `.gif` is now a supported image type — as a gallery frame or a single image —
  rendered natively by the browser (no transcode).
- Videos, TikTok galleries, and gallery soundtracks are untouched: the change is confined to the
  directory scanner (the Range byte-serving path is byte-identical), and it adds/removes **zero**
  items on the existing feeds.

## 0.12.0 — gallery-audio pause, trackpad swipe, debug overlay override

Small follow-ups to the gallery-audio feature (0.11.0), each device-verified.

- **Tap to pause a gallery's soundtrack**: on a photo post with audio, a single tap
  pauses/resumes the music (a double-tap still likes, and never blips the audio). The
  ♪ chip dims while paused. Under the hood the audio element keeps playing (muted) so
  it holds its iOS audio-route grant — resume is instant.
- **Trackpad swipe**: on a laptop/desktop trackpad, a two-finger horizontal swipe now
  pages through a gallery's images (it follows your fingers and snaps, like the touch
  swipe); vertical still scrolls the feed.
- **`?debug=1`**: append `?debug=1` to the URL to force the diagnostic playback overlay
  on, independent of the `DEBUG_PLAYBACK` env (handy when a cached bundle would otherwise
  hide it).

## 0.11.0 — gallery audio (+ crop refinement)

Photo-post galleries now **play their soundtrack** — the TikTok track that ships beside the
frames — looping and mute-respecting, right in the feed. This completes the image-galleries
feature (0.10.0 was images-only). Includes a gallery cropping refinement from device-verify.

- **Gallery soundtrack**: a photo post with a `<id>.{m4a,mp3}` track beside its frames plays it,
  looping, in sync with the feed's mute state — silent until you turn sound on, silent again on a
  video or a soundtrack-less gallery. A ♪ chip marks a gallery that has audio (bright while it's
  playing, dim when muted).
- **One audible element, ever**: gallery audio rides a single persistent, gesture-blessed
  `<audio>` channel — never a `<video>`, never the pool. When a gallery is active the whole video
  pool is muted, so at most one element is ever audible; scrolling between videos and galleries
  hands audio off cleanly with no Bluetooth-route glitch. The video sound-carry machine is
  byte-unchanged.
- **Served over the same path**: soundtracks stream through the Range-correct `/api/media`
  endpoint (audio MIME types added); a track counts as gallery audio only when matching `<id>_NN`
  frames exist, so a stray audio file is never served on its own.
- **Crop refinement**: gallery photos letterbox sooner than videos — wide/square/landscape photos
  now show the whole image instead of cover-cropping a large chunk (videos are unchanged). Fixes
  "cropping on a gallery sometimes cuts out a lot of the image."

_(Follow-up: tap-to-pause a gallery's audio, and a `?debug=1` overlay toggle — shipping next.)_

## 0.10.0 — image galleries (TikTok photo posts)

forya now renders **photo posts** — multi-image "carousel" posts — as swipeable galleries
**alongside** videos in the same feed. Content flows through the existing pipeline (tiktok-sync
lays the images on disk, forya groups + renders them); no new service, no DB. **Images-only** in
this release — a gallery's soundtrack is a follow-up.

- **Swipeable galleries**: a photo post's frames render as a horizontal carousel with a
  finger-follow drag (tracks your finger in real time, rubber-bands at the ends, snaps on release
  by distance or flick), an index indicator (dots for a small gallery, an `N / M` counter for a
  large one), accessible prev/next buttons, and per-frame letterboxing.
- **One post = one item**: the dir-scan groups flat `<id>_NN.<ext>` frames by post id into a single
  gallery item (ordered by index); like/favorite/hide/share and the `/liked` view all treat a
  gallery as one unit. Videos are unchanged — a video item is byte-identical to before.
- **Double-tap to like** works on a gallery exactly as on a video (heart burst included).
- **Full-carousel share**: sharing a gallery mints a link whose page renders the **whole**
  swipeable set (a bulletproof, script-free image rail); each frame is served token-scoped and
  allowlisted to that gallery's own frames.
- **No decoder cost**: galleries never touch the pooled-`<video>` cure machine — an image is never
  a `<video>` source, a gallery consumes no decoder, and it can't perturb playback/sound of the
  videos around it. The pool keeps the nearest _videos_ warm across runs of galleries.
- **Range endpoint unchanged**: gallery frames serve through the same Range-correct `/api/media`
  path (the byte math is untouched); image MIME types were added so a frame serves as `image/*`.

## 0.9.0 — favorites view (long-press the heart) + reliable filled-heart indicator

The double-tap / rail-heart favorite (0.8.0) gains a home. All client-side and presentational;
the byte-serve (Range) path and the favorite cheap-scan latency are untouched.

- **Favorites view** (`/liked`): long-press the rail heart to open your liked clips as a feed,
  **newest-liked-first**, rendered by the same player (works with or without posters). A
  persistent "♥ Favorites" header chip + a back chevron, and an empty state when nothing's liked.
  Sources the in-memory manifest + the small `starred.json` (`readStarredOrdered`) — zero new
  directory scan or per-file stat, so the cheap-scan stays byte-identical.
- **Reliable filled-heart indicator**: the rail heart fills the instant you scroll to an
  already-liked clip, painted on the first frame (SSR-seeded) with no empty→filled flash on
  reload. The starred store now preserves insertion order so the view can list newest-first.
- **Enter/leave feedback**: transient "Entered favorites" / "Left favorites" toasts.

## 0.8.7 — play-button overlay syncs with external play/pause (BT/AirPods/lock-screen)

The center play-button overlay only updated on on-screen taps: it keyed on `activePaused`,
the cure's synchronous play-INTENT, set imperatively in the tap/gesture handlers. The pooled
`<video>` had no `pause`/`play` listener, so an external media-key toggle — the Bluetooth
button, AirPods, the lock screen — fired native play/pause on the active element that nothing
observed, leaving the overlay stale (paused yet no play button, or vice-versa).

- **A separate `activeShowPlay` state now drives the overlay,** fed by active-slot-gated
  `play`/`pause` listeners that reflect the active element's real paused state. `activePaused`
  (the cure intent) is byte-identical, so the playback/cure machine and the M6 double-tap
  behaviour are unchanged. Observe-only: no new `play()`/`pause()` path. Operator-verified
  on-device (the overlay now tracks BT/AirPods/lock-screen, not just taps).

## 0.8.6 — recycle wrong-fit flash (applyFit uses manifest dims on src-swap)

A follow-on to the 0.8.2 element-dims fit. On a pool recycle, `applyFit` ran before
`v.src` was reassigned while the pooled `<video>` still held the OUTGOING clip's
`videoWidth/Height` — the element is not emptied synchronously when `src` is reassigned
— so a truthy-stale element dim won over the incoming clip's manifest dims and painted a
transient WRONG fit (cover/contain inverted on orientation-heterogeneous neighbours)
until `loadedmetadata` re-fit.

- **`applyFit` gains `useElementDims` (default true); the recycle path passes `false`**
  to force the incoming clip's manifest dims (the element's own dims are about to be
  discarded). The active card and rotation re-fits keep the default (real, loaded dims);
  `loadedmetadata` still re-fits the recycled slot with the new clip's real dims once it
  loads. Presentation-only: the 9 cure fns and the start-paused guarantee are
  byte-identical, and the `pickFit` math is unchanged (still covered by `fit.test.ts`).
  Operator-verified on-device (no wrong-crop flash across portrait/landscape neighbours).

## 0.8.5 — cache-correctness hardening (scan-cache key + poster meta key)

Two latent keying bugs from the post-0.8.4 adversarial review. Both are correctness
fixes with no behavior change on a stable, already-warm feed; the playback/cure
machine, the byte-serve (Range) path, and the favorite cheap-scan are byte-identical.

- **The scan cache now keys on `cheap` (the output shape).** The in-process scan
  cache / single-flight key omitted `cheap`, which selects whether a scan returns the
  readdir-only shape (no per-file stat) or the full-stat shape (size + mtime). A cheap
  and a full-stat scan of the same directory shared one cache entry, so the second
  caller could receive the first's wrong-shape manifest. All three cache touchpoints
  now key through one `scanKey(videoDir, ignoreHidden, cheap)` helper so they cannot
  drift apart.
- **Poster/metadata generation keys on the file's authoritative mtime.** The poster
  route generated under the client-supplied `?v=` manifest mtime, but the scan/probe
  path reads the cached meta + poster back under the file's real mtime. On a re-encoded
  or re-synced clip the two diverged, giving a permanent read-miss: no intrinsic
  dimensions (layout shift / wrong fit) and imageless share-link cards. Generation now
  uses the file's `lstat` mtime; the serve attempt still honors the `?v=` fast path.
  Latency-neutral (no new per-request I/O). This also re-warms the 0.8.4 share-card
  posters, since `/share/<token>/poster` reads under the same mtime.

## 0.8.4 — share links (off-network, scheme B capability tokens)

Adds a per-clip share link that resolves OFF the LAN: tap share on a clip and send
someone a URL that plays just that clip, without exposing the feed or asking the
recipient to authenticate. Built as stored capability tokens (scheme B) — no signing
secret, and per-link revoke is a row delete. The playback/cure machine and the
byte-serve (Range) path are unchanged; the whole feature is gated on a writable volume
and is inert (byte-identical to 0.8.3) without one.

- **Share a single clip via an unguessable link.** `GET /api/share/<name>` (authed,
  like the rest of `/api`) mints — or reuses, deduped per clip — a 256-bit CSPRNG
  capability token stored in `share.json` under `DATA_DIR` (atomic tmp+rename,
  serialized write-queue, in-memory cache — the `starred.json`/`hidden.json`
  discipline). The token maps to exactly one clip; revoke = delete the row.
- **`/share/<token>` is a standalone, unauthenticated player.** The hub bypasses
  forward-auth for `/share/*` only (the mint stays gated). The page is a plain
  `<video controls playsinline>` with no feed/pool/gesture code — entirely outside the
  sound-on cure machine. Bytes stream from `/share/<token>/media` over the same
  Range-correct path as `/api/media` (the shared `serve()` with its `lstat`
  symlink-reject — load-bearing on this unauth surface). Any miss
  (unknown/revoked/disabled token) is a uniform 404 with no existence oracle.
- **Rich link-card previews (iOS, Discord, …).** The player page carries Open Graph +
  Twitter meta (`og:title`/`og:url`/`og:image`/`og:video`) so a shared link renders a
  playable card instead of offering the raw `.mp4` file. `og:image` is served by a
  dedicated unauthenticated `/share/<token>/poster` route that is cache-read-only — it
  never spawns ffmpeg, so the public surface can't be used to trigger work.
- **Off-network base + graceful fallback.** `PUBLIC_SHARE_BASE` makes the minted URL
  resolvable off the LAN. The feature hard-gates on a writable volume: with no
  `DATA_DIR` the share routes 404, the client advertises nothing, and `share()` falls
  back to the direct (LAN) URL — never a half-enabled mint.
- **Ownership scaffold for a possible per-user future.** Tokens carry an `owner` field
  (a `__shared__` sentinel today) threaded through a `currentOwner()` seam, so a later
  per-user (OIDC) switch is a single localized change; no per-user logic ships now.

## 0.8.3 — server-side hide (cross-device) + media symlink hardening

Promotes "hide from feed" from a browser-local mark to a server-persisted,
cross-device one (mirroring the 0.8.0 starred subsystem), and closes a symlink-escape
on the byte route. The playback/cure machine and the byte-serve (Range) path are
unchanged; the feed exclusion is in-memory and adds no per-file work, so the 0.7.0
cheap-scan stays cheap.

- **Hidden videos persist server-side, gated on a writable volume.** A single
  `hidden.json` under `DATA_DIR` (atomic tmp+rename, serialized write-queue,
  in-memory cache — the same discipline as `starred.json`), exposed via
  `GET /api/hidden` and idempotent `PUT`/`DELETE /api/hidden/<name>`. With no
  `DATA_DIR` the feature is inert and the hide stays browser-local, exactly as before.
- **The feed excludes hidden items server-side.** `/api/feed` and the SSR page
  filter the manifest through an in-memory hidden set (zero filesystem cost; a no-op
  identity when nothing is hidden, so the response is byte-identical to 0.8.2 on a
  feed with no hides). The favorite cheap-scan stays ~30ms.
- **The hide button persists + syncs.** Hiding a clip optimistically removes it
  locally and `PUT`s to the server; undo `DELETE`s; on load the client seeds from
  `GET /api/hidden`, so a clip hidden on one device stays hidden on another.
  Best-effort (a failed write just isn't persisted); the local-only localStorage
  hide remains the fallback when the feature is off.
- **Security: `/api/media` no longer follows symlinks out of `VIDEO_DIR`.** The byte
  route now `lstat`s (not `stat`s) and rejects symlinks → 404, so a link planted in
  the source dir can't stream an out-of-dir file. Mirrors the poster route's existing
  guard; the Range byte math is unchanged.

## 0.8.2 — portrait-clip cropping fix (landscape/desktop)

Resolves a cropping regression: a portrait clip on a landscape/desktop viewport was
filled edge-to-edge (`cover`), chopping its top and bottom, instead of letterboxing.
Presentation-only — the playback/cure machine and the byte-serve (Range) path are
byte-for-byte unchanged; `fit.ts`/`pickFit` are untouched.

- **The fit decision now reads the element's own intrinsic dimensions.** The 0.7.0
  cheap-scan feeds (favorite, and liked until POSTERS warms) carry no `width`/`height`
  in the manifest, so `applyFit`'s `pickFit(item.width, …)` fell through the
  unknown-dims guard and returned `cover` — cropping a portrait clip on a wide
  viewport. `applyFit` now prefers the pooled `<video>`'s own `videoWidth`/`videoHeight`
  (falling back to the manifest dims), and the existing `loadedmetadata` listener
  re-fits the slot once the real dimensions are known. Correct fit on every feed at
  zero server cost.
- **Pre-existing since 0.7.0** (the cheap scan dropped intrinsic dims for non-poster
  feeds): consistent on desktop, occasional on mobile for off-aspect clips.

## 0.8.1 — play/pause flicker fix (iOS tap-highlight)

Resolves the "brief flicker on a play/pause tap" tracked as a known issue in
0.8.0. Presentation-only — the playback/cure machine and the byte-serve (Range)
path are byte-for-byte unchanged; the only change is one CSS property on the tap
target.

- **The flicker was iOS Safari's default tap-highlight.** The full-bleed tap
  target (`.tap`, `inset: 0`) is a real `<button>`, so iOS painted a translucent-
  black highlight over the _entire_ card on every press — a ~7% whole-video dim
  that rode the active touch (a ~2-frame flash on a quick tap, sustained while a
  finger was held). Setting `-webkit-tap-highlight-color: transparent` on `.tap`
  removes it; the center play (▶) affordance and all behaviour are untouched.
- **Pre-existing, not a 0.8.0 regression.** The same flash was present on 0.7.1.
  Pinning it took a 60fps device capture + per-region luma: three source-guessed
  CSS fixes (a play-state reconcile, a pooled-video `translateZ`, a rail
  `backdrop-filter`) were each falsified on device first. The capture showed the
  dim is _uniform across the whole video_ (not a scrim behind the ▶) and rides the
  press rather than the paused state — the signature of the native tap-highlight.

## 0.8.0 — double-tap-to-favorite + POSTERS/DATA_DIR decoupling + warm-on-boot

Server-persisted favorites, a feed-config decoupling that protects the 0.7.0
cold-load win, and an eager boot scan. The playback/cure machine and the
byte-serve (Range) path are unchanged.

- **Double-tap to favorite.** Double-tap the active video to toggle a favorite
  (a filled heart) with a tap-point heart burst; a rail heart button is the
  explicit, a11y-friendly equivalent. Spam-tapping spawns a heart per tap but
  toggles the mark only once (no flicker). Single-tap stays play/pause, the same
  gesture byte-for-byte (the sound-on cure machine is untouched);
  `touch-action: manipulation` on the tap target kills the iOS double-tap-zoom.
- **Favorites are server-side, gated on a writable volume.** A single
  `starred.json` under `DATA_DIR` (atomic tmp+rename, serialized write-queue,
  in-memory cache — `starred.ts`), exposed via `GET /api/starred` +
  `PUT`/`DELETE /api/starred/<name>`. Fully decoupled from the feed scan — a mark
  never rescans or touches the video pool. With no `DATA_DIR` the feature
  silently disables (the heart doesn't show).
- **`POSTERS` decoupled from `DATA_DIR` (protects 0.7.0).** `DATA_DIR` now just
  means "a writable volume is present" (the prerequisite for favorites). A new
  `POSTERS` env (default **off**) gates poster/metadata generation, and the 0.7.0
  cheap-scan now keys on `POSTERS`, not on `DATA_DIR` — so a feed that mounts a
  volume for favorites but leaves posters off keeps the ~30ms cold `/api/feed`
  (a naive "DATA_DIR ⇒ full stat" would have silently regressed it back to ~24s).
  Generation is gated at the chokepoints (`/api/poster`, `enrichItems`, the
  worker), so a posters-off feed spawns zero ffmpeg and the generators themselves
  stay byte-unchanged.
- **Warm-on-boot.** A background feed scan kicks at server start
  (`hooks.server.ts` `init`, fire-and-forget) so the first visitor after a
  restart gets a warm feed instead of triggering the cold scan.
- **New app icon** (replaces the placeholder mark).

**Known issue (pre-existing, tracked for 0.8.1):** a brief black flicker on a
play/pause tap. It predates 0.8.0 (the same flash is present on 0.7.1) and is
being investigated capture-first; it does not affect playback or favorites.

**Deploy note:** because `DATA_DIR` no longer implies posters, feeds that want
posters must set `POSTERS=true` explicitly at cutover (otherwise they silently
lose posters); a favorites-only feed sets `DATA_DIR` alone.

## 0.7.1 — documentation polish (public-presentability)

Docs only — **no code or behaviour change** (the runtime image is identical to
0.7.0 apart from source-comment text). Tidied for the public repo:

- Removed a dangling reference to an untracked internal investigation note from the
  `Feed.svelte` comments, `handoff.md`, and the 0.6.0 changelog entry — the root
  cause it pointed to is already documented inline in the 0.6.1 section.
- Dropped a stale "Future TODO" for an ffmpeg poster endpoint that actually shipped
  in 0.5 (the posters/metadata subsystem).
- Refreshed the README demo note and the brand-icon note to match what's shipped.

## 0.7.0 — initial-load latency: serve-stale feed + readdir-only scan

Cold `/api/feed` on the big feeds dropped from **~24s to ~30ms**. The directory
lives on a CIFS/SMB3 mount where each per-file `stat` is a network round-trip, and
the scan did one `stat` **per file** on the request path — 11,878 files ≈ 23.7s
cold. A bare `readdir` of the same directory is ~1.2s (SMB returns directory
attributes inline), so the per-file stats were the whole cost. Two changes, server-
side only — the playback/cure machine and the byte-serve (Range) path are untouched.

- **Serve-stale-while-revalidate.** The request path never blocks on a directory
  scan: it returns the last-known-good manifest from memory instantly and only
  schedules a background re-scan when due (single-flight, throttled to ~30s). A
  fresh or just-restarted container with no manifest yet serves an empty feed with
  a `warming` flag; the page shows a brief "warming up" screen and re-loads until
  the first background scan lands (~1–2s). No persistence, no new mounts, no config
  change.
- **Readdir-only scan (no per-file stat).** On feeds without the poster/metadata
  cache (the large feeds), the scan is now a single `readdir` and drops `size`/
  `mtime` — nothing there consumes them (posters off, and the feed is always
  shuffled so modified-time order is discarded anyway). The poster feed keeps the
  full stat (modified-time is its cache key). Base order is now by **name** (a
  stable total order) so server-rendered and lazily-fetched pages stay in sync
  without modified-time.
- **Info-overlay size on demand.** With `size` no longer in the manifest on the
  large feeds, the info panel fetches it for the single open card via a `HEAD`
  request (the media endpoint already returns `Content-Length`) — one request, on
  demand, never a scan. `FeedItem.size`/`mtime` are now optional.

Internal: `tryPlayActive`'s nested play-retry ladder was refactored into a small
`attempt()` helper — pure readability, behaviour byte-identical (same retry order,
gesture-generation guards, and the always-muted cure invariant), device-reverified.

## 0.6.2 — pool keyed by clip identity (hide/undo correctness) + foreground re-drive

Two correctness fixes on the pooled-`<video>` play machine, both client-only.

**Hide/undo now rebinds to the right clip.** The pool's slot→clip binding, reveal
state, and fresh-arrival tracking were keyed by **visible index**. Hiding or
un-hiding a card re-indexes the visible list, so those index-keyed maps could point
a pooled element at the wrong clip (wrong video in the cell, a fresh clip painted as
already-revealed, or a promoted clip not restarted to `t=0`). They're now keyed by
the **stable clip name** (mirroring the slot-`<div>` map, which was already
name-keyed): a slot follows its clip across a re-index. Coverage stays positional
(an index window around the active card, IntersectionObserver-driven); the
index→name translation happens once, at the pool-sync boundary. Gated behind
`ALLOW_HIDE`, so it only affects the hide-enabled feeds — verified on device (hide
the active card → next clip slides in from the top, correct clip, clean reveal; undo
restores the right spot).

**The feed re-drives on foreground.** iOS pauses inline `<video>` when the tab or app
backgrounds; on return nothing re-started the pool, so a becoming-active card could
land on a silently-paused element. Returning to the foreground (`visibilitychange` /
`pageshow`) now re-drives the pool, resuming playback **in place** (no restart — you
keep your spot); if sound was on, it resumes audible.

The always-muted cure and the 0.6.1 in-gesture bless model are **untouched** — this
is bookkeeping (which slot shows which clip), not a change to the play/mute logic. No
`<video>` ever does an ungestured unmuted `play()`.

### Changed

- **Pool slots, reveal flags, and fresh-tracking are keyed by clip name, not visible
  index** (`slotToName` / `revealedByName` / `lastDrivenName`). `coverage()` stays
  index-based (positional); `reassignPool` is now generic over the key type.
- **The pool re-syncs on any change to the visible list** (hide/undo/append/reorder),
  not just a length change.

### Added

- **Foreground re-drive** — `visibilitychange` + `pageshow` listeners re-drive the
  pool when the tab/app returns to the foreground, reusing the existing drive path
  (no new playback path). Audio resumes on focus.

## 0.6.1 — first-card two-tap fix (muted-autoplay + in-gesture unmute)

The 0.6.0 first card sometimes needed **two taps** to start with sound. Unmuting a
paused, fully-buffered idle `<video>` via an in-gesture `pause()→muted=false→play()`
is the "start audible from a buffered paused element" transition WebKit refuses (a
cold element one-tapped only incidentally — its `play()` _is_ the load WebKit
blesses). Fixed by switching to the canonical iOS tap-to-unmute shape: the active
card now **muted-autoplays continuously** and the first tap just flips `muted=false`
**synchronously in the gesture** on the already-playing element — which WebKit
grants because there's no separate "start audible from paused" decision. Verified
on device (iOS 26.5.1): one tap → sound.

This **reverts the 0.6.0 "start-paused" model** back to muted-autoplay. The always-
muted cure is unchanged as a hard invariant: **no `<video>` ever does an ungestured
unmuted `play()`** — every `play()` is muted, and the only unmute is a flip on an
already-playing element (off-gesture only once the pool is blessed + the element is
confirmed playing). The sound-on carry (card→card + across auto-advance) is
unaffected.

### Changed

- **Active card muted-autoplays on load** instead of sitting paused on its poster;
  the rail's muted icon is the "tap to unmute" affordance. The pool's neighbours
  also play muted continuously, so the bless gesture only ever flips `muted=false`
  on already-playing elements.
- **`blessPool` is now a bare synchronous `muted=false` flip** (no `pause()` /
  `play()` / `await`), re-muting neighbours in the same loop.
- **Reverted the 0.6.0 `blessed` gate on `shouldRetryOnPlayable`** — the `canplay`
  self-heal again recovers a cold pre-bless muted-autoplay; the retry is always a
  _muted_ play (audible output is gated separately), so it stays cure-safe.

### Added

- **`ua=` in the DEBUG overlay** — `navigator.userActivation.isActive` captured at
  the bless flip, to read gesture-liveness on device.

## 0.6.0 — sound-on carry via a pooled `<video>` rearchitecture

The headline feature: **turn sound on once and it carries** — across scrolls
**and** across programmatic auto-advance — which the old fresh-`<video>`-per-card
design could never do on iOS. Root insight (harness-proven on iOS 26.5.1): iOS's
"may-play-unmuted" grant is **per-element, durable, and survives `src` swaps**. So
`Feed` now owns a small fixed **pool** of persistent `<video>` elements
(`POOL_SIZE = 3`, prev/cur/next) and reparents + `src`-recycles them across cards
instead of mounting one per card. A pool blessed once in a gesture carries sound
through every later card and auto-advance. Decoder count is bounded by the pool
(3) — fewer than the old windowed ~6.

The always-muted cure (0.5.5) is preserved as a hard invariant: **no `<video>`
ever does an ungestured unmuted `play()`.** The feed starts "paused-but-unmuted" —
the first tap is a genuine in-gesture play that mints the per-element grant.

### Added

- **Pooled `<video>` play machine** — pure, tested coverage/recycle math in
  `src/lib/pool.ts`; `Feed.svelte` owns the elements. `VideoCard` is now a
  presentation shell (poster / reveal / seek / tap), no `<video>`.
- **Sound carries card→card and across auto-advance** after one sound-on tap.
- **First-MB prewarm** — a side-channel `Range: bytes=0-1048575` fetch warms each
  covered card's moov + first GOPs into the HTTP cache (faster first paint,
  notably on slower links); superseded prewarms abort on a fast flick.
- **Desktop a11y** — keyboard `:focus-visible` rings, `prefers-reduced-motion`
  honored (scroll + cross-fades + spinner), the global Space handler no longer
  shadows a focused control, and the seek slider announces a time readout.
- **Auto-advance skips an errored card** (404 / decode-fail) instead of dead-
  ending, capped (3 consecutive, reset on a successful play) so an all-broken feed
  can't cascade.

### Fixed / changed

- Rotation/resize now re-fits already-parked pooled videos (was: only on a
  `src`-swap), so a portrait clip no longer stays mis-letterboxed after rotate.

### Removed

- Dead code: `src/lib/window.ts` + `feedWindow` (superseded by `pool.ts`
  coverage), `loadMute` (the feed starts unmuted by design), and the unused
  `shouldGestureUnlock` export (its logic lives inline in `Feed.onTouchEnd`).

### Known issues

- **First-card two-tap (tracked for 0.6.1).** Turning sound on for the very first
  (cold) card can need a second tap while it buffers. It's a **documented WebKit
  policy** — unmuting a paused, fully-buffered idle element off gesture-driven
  playback is refused; on the LAN the element is ~always buffered at tap (a
  prewarm-off A/B confirmed prewarm is not the cause). Sound carries cleanly once
  started. The fix (muted-play-then-unmute in-gesture) is a core-bless rewrite
  needing on-device confirmation — deferred.
- **Silent/ringer switch.** On iOS the hardware silent switch mutes inline video
  audio regardless of a valid unmute — a platform constraint, not a bless bug.

## 0.5.5 — always-muted autoplay (fixes the residual iOS autoplay break)

Root-caused the residual every-~8-videos autoplay break: it was **unmuted
autoplay**. iOS Safari only grants gesture-free autoplay to a **muted** element;
once the user turned sound on, the persisted preference was applied to every
card's autoplay (`v.muted = muted`), so each fresh card did an _unmuted_ `play()`
→ `NotAllowedError` → autoplay revoked document-wide until a gesture. (Confirmed
on-device: a muted feed scrolls infinitely with zero breaks; the instrumentation
overlay pinned the reject as `NotAllowedError`, not decode/resource/readiness.)

### Fixed

- **Autoplay is now ALWAYS muted** (`VideoCard.tryPlay` sets `v.muted = true`
  unconditionally), so it's gesture-free and never trips `NotAllowedError`. The
  persisted sound preference no longer reaches a fresh autoplay — restoring the
  criterion-3 gesture-free-muted-autoplay contract.
- **Sound-on is honored by unmuting only the ACTIVE card, inside a gesture**
  (`toggleMute`, and the `touchend` handler so sound carries across scrolls) — a
  property set on an already-playing element, never a `play()`, so it can't
  re-trip the gate. The mute `$effect` no longer reactively unmutes.

## 0.5.4 — gesture-unlock two-tap fix + playback instrumentation

Fixes the two-tap regression 0.5.3 introduced, and adds a dark-by-default
diagnostic overlay used to chase the residual iOS autoplay break. Frontend only;
the serving layer is byte-untouched.

### Fixed

- **Two-tap recovery regression (0.5.3):** the gesture-unlock listener fired on a
  stationary tap as well as a scroll, so a tap would `play()` (via `touchend`) and
  then the synthesized `click` → `togglePlay` would immediately `pause()` it —
  needing a second tap. The unlock now fires only on a real scroll-drag
  (`touchMoved` > 10px); a tap is handled solely by `togglePlay` (which already
  plays in-gesture). The redundant container `click` listener is dropped.
  `shouldGestureUnlock` now takes `{ activeBlocked, moved }` (pure + tested).

### Added

- **`DEBUG_PLAYBACK` diagnostic overlay (default OFF, inert in prod):** when set,
  surfaces a live `<video>`/readyState count + a rolling per-card play-event log
  (attempt / reject + `err.name` / error + code / playing) and the build SHA
  (`build=<sha8>`, baked via the Dockerfile `BUILD_SHA` arg ← CI). A diagnostic
  aid for the autoplay investigation; never enabled on a release deploy.

## 0.5.3 — gesture-unlock autoplay recovery + poster cross-fade

Fixes the **document-wide** iOS autoplay break the operator reproduced on-device
(#287): a single muted-`play()` rejection (~1 in 8 cards) doesn't just stall one
card — it revokes autoplay permission for the **whole document**, so every later
card also stops autoplaying until a real user gesture restores it ("one tap
unlocks all"). This is a different axis from 0.4.0 (decoder cascade) and 0.5.1
(per-card buffer/race), and it's why 0.5.1's self-heal couldn't catch it — the
block is gesture-level, not buffer-level. Root cause: 0.4.0 removed the
session-scoped gesture-unlock path (`playback.svelte.ts`), leaving no recovery.
Frontend only; the serving layer is byte-untouched and the cascade guard /
single-IntersectionObserver invariants are intact.

### Fixed

- **Document-wide autoplay revocation:** Feed now re-attempts `play()` on the
  active card **synchronously inside the next user gesture** (`touchend` + `click`,
  both passive) whenever that card is autoplay-`blocked`. Running the call in the
  gesture's stack is what re-grants iOS's document-wide permission; the active
  card plays and every subsequent card autoplays again via its normal path. The
  retry fires only when blocked — never over an intentional pause, and a no-op on
  a healthy card. `touchend` (not `pointerup`) because a scroll-fling fires
  `pointercancel` and stops pointer events, exactly the case being recovered.
  Decision extracted to the pure `shouldGestureUnlock` (unit-tested); VideoCard
  reports its blocked state to Feed via a new `onblocked` callback. The 0.5.1
  self-heal is kept — it still catches the non-revoked buffer/handover cases.
- **Poster → video black flash:** the placeholder (gradient + poster) now stays
  mounted and cross-fades out over the same 0.25s the `<video>` fades in, instead
  of hard-cutting on first paint — so the black `<video>` background no longer
  shows through for a frame on reveal.

## 0.5.2 — tap-to-copy clip ID (debugging aid)

A small operator-requested hotfix to unblock cataloguing which clips still
mis-autoplay: the info panel's clip ID is now tap-to-copy. Frontend only; the
serving layer is byte-untouched.

### Added

- **Copy clip ID:** tapping the ID in the info panel copies the `/api/media`
  filename via `navigator.clipboard` (works on iOS Safari over HTTPS) with a
  brief "Copied ID ✓" toast. If the clipboard API is unavailable/blocked the ID
  is `user-select:text`, so a long-press → Copy still works.

## 0.5.1 — autoplay self-heal + worker key cleanup

Fixes two pre-existing (0.4.x) iOS autoplay residuals the operator hit on-device:
a fast-scroll-settled card that stayed dark, and an isolated `play()` rejection
on an otherwise-conformant clip. Both traced to the same root — the 0.4.0
single-`requestAnimationFrame` retry (~16ms) is far too short for a freshly-
mounted card's first buffer over a slow origin, after which the card released its
decoder with no way to recover. Frontend only; the serving layer (Range/media/
config/scan) is byte-untouched, and the 0.4.0 cascade guard is intact.

### Fixed

- **Autoplay self-heal:** the active `<video>` now re-attempts play on
  `canplay`/`loadeddata` (when the media reports it can play) via the pure,
  tested `shouldRetryOnPlayable` (`src/lib/playback.ts`) — so a settled-but-not-
  yet-buffered card plays the moment it's ready instead of going dark. For the
  complementary case — an already-buffered clip that lost a decoder-handover race
  (where `canplay` already fired and won't re-fire) — a single bounded,
  generation-guarded delayed re-attempt fires when `isMediaReady(readyState)` at
  rejection time. The two paths are mutually exclusive by `readyState`.
- **Release only on real errors:** a transient `play()` rejection now surfaces
  tap-to-play but keeps `src` (so the self-heal can fire). Dropping `src` to free
  the decoder is reserved for a genuine media `error` (the actual cascade case)
  and for unmount — unchanged.
- **Worker job key:** the single-flight key separator was a literal NUL byte,
  which flagged `worker.ts` as binary to git; switched to a space (no behaviour
  change).

## 0.5.0 — self-generated posters + metadata (opt-in via DATA_DIR)

forya now generates its OWN posters and video metadata, so the public project
stands on its own given just a library dir — no external importer needed.
**Entirely opt-in:** with `DATA_DIR` unset (the default) the feature is fully
dark — no ffmpeg ever spawns, nothing is written anywhere, and every response is
byte-identical to before. The read-only `/srv/videos` contract is unchanged;
forya writes only under `DATA_DIR`.

### Added

- **`DATA_DIR`** (new, optional): a writable dir forya owns for its generated
  poster/metadata cache. Unset → feature off. The image declares `VOLUME /data`
  (owned by `node`); enable with `-e DATA_DIR=/data -v forya-data:/data`.
- **Metadata** (ffprobe): each video's width/height/duration, cached and added
  **additively** to the feed manifest. The client uses width/height to **pre-set
  object-fit before the video loads — killing the fit-jump** on off-aspect clips.
- **Posters** (ffmpeg): a thumbnail (~0.5s frame) per video, served from the new
  `GET /api/poster/<name>?v=<mtime>` route and shown in the placeholder until the
  video reveals. The route is path-guarded (`safeMediaPath` + `lstat`, no symlink
  escape), reads the cache only, and **degrades to `204` → the gradient
  placeholder** when there's no poster yet (never 500s, never stalls).
- **Background worker**: generation runs lazily and bounded so ffmpeg never
  competes with serving — concurrency 1, single-flight per `name+mtime`, queued,
  kicked on a poster cache-miss (no boot-time bulk encode), spawned at low
  priority (`nice` + best-effort `ionice`). The ffmpeg spawn is never on a request
  or Range path.

### Build

- Runtime image adds `ffmpeg`/`ffprobe` (~80MB, alpine; only used when
  `DATA_DIR` is set). Base image is now **digest-pinned** (ffmpeg floats within
  the alpine branch). Resolved at build: **ffmpeg 8.0.1**.

### Notes

- The serving core (`resolveRange`, the scan, `safeMediaPath`) is byte-unchanged;
  the only serving-four edit is the additive `DATA_DIR` read in `config.ts`.

## 0.4.0 — playback resilience (autoplay cascade + load priority)

Operator on-device found that a per-video iOS muted-autoplay rejection (some
source clips are oddly encoded — a transcode/normalization concern, separate)
also broke the **next** preloaded video. Root-caused (with a complete code
review) to three missing guards in the client playback state machine; all three
fixed here. Frontend-only — the serving layer is untouched.

### Fixed

- **Autoplay cascade.** A failed autoplay used to (a) keep retrying on a card the
  user had already scrolled past, (b) never release its decoder, and (c) sit
  beside an eagerly-preloading neighbour — so one bad clip poisoned the next.
  Now: the play retry is **generation-guarded** (a stale/scrolled-past/destroyed
  attempt no-ops; `AbortError` is treated as benign, not a failure), a
  **definitively-failed video releases its decoder** (drops `src`, re-attached on
  tap — the placeholder already covers it visually), and a `MediaError` is
  handled (`onerror`) instead of leaving an eternal spinner. One bad video now
  shows only its own tap-to-play and never breaks the next.
- **Load priority (slow connections).** Preload is now **readiness-gated**: until
  the currently-showing video actually reaches `playing`, it is the _only_ card
  fetching (neighbours stay mounted but idle). The feed loads the current video
  first instead of pulling several at once on a cold start, and on scroll the
  about-to-play card immediately becomes the priority. This also removes the
  decode contention that fed the cascade.

### Changed

- Removed the now-dead `playback.unlocked` flag (0.3.1's unconditional retry left
  it with no readers).

### Notes

- No new env vars (clean watchtower swap). The muted+playsinline autoplay-on-load
  is still gesture-free; the single IntersectionObserver and mount-window are
  unchanged (only the `preload` hint is priority-gated).
- The _reason_ some clips reject autoplay (inconsistent fps/colorspace) is a
  separate source-normalization effort; 0.4 makes the player resilient to it.

## 0.3.2 — kill the cold-scan stall (dir-mtime cache + single-flight)

Serving-layer perf fix for the large-feed cold load. Pre-existing (0.3.0 had it
under the black screen), surfaced once 0.3.1 cleared everything else. The HTTP
Range contract and the rest of `videos.ts` are byte-unchanged — only the
scan/cache block changed.

### Fixed

- **~9s cold page load on the largest feed (11.9k files).** The directory scan
  is now cached and **invalidated by the directory's mtime** instead of a short
  wall-clock TTL (which was shorter than the scan itself, so it re-scanned almost
  every request). A stable feed directory scans **once**, then serves instantly;
  it re-scans only when the directory actually changes (a dir mtime bumps on
  entry add/remove/rename — exactly when the manifest changes).
- **Concurrent-request stacking.** Concurrent scans of the same directory now
  **single-flight** — they share one in-progress scan instead of each launching
  their own (a 3× burst had stacked to 35–41s).

### Notes

- In-memory only — no new env vars, no writable volume, no `/docker` change; the
  image stays stateless (clean watchtower swap). A single cold scan per deploy is
  expected and acceptable.
- Edge: a file changed in place without an add/remove/rename won't bump the dir
  mtime, so its updated sort position could be stale until the next entry change
  — negligible for write-once downloads (documented in `handoff.md`, with a
  readdir-fingerprint fallback noted as the escape hatch).

## 0.3.1 — regression hotfix (black screen, scroll autoplay, slow load)

Hotfix for regressions the operator's on-device iPhone smoke found in 0.3.0.
Entirely frontend / page-load — the serving layer (Range resolver, media route,
server config) is byte-unchanged.

### Fixed

- **Black screen on large feeds** (liked/favorite, 8k–12k files): the feed used
  to mount a full `<video>` component for _every_ item; now only the cards inside
  the lazy-load window mount a player (off-window cards are a cheap placeholder),
  capping live decoders regardless of feed size. Removed the 0.3.0 first-frame
  `currentTime` nudge (which painted a black frame under memory pressure) in
  favour of a **reveal-gate**: the `<video>` only becomes visible once it has
  actually started playing, so a blocked/pre-play card shows the placeholder, not
  black.
- **Scroll-to-next autoplay** (best): a freshly-active card now retries its muted
  autoplay once on rejection (still gesture-free — not gated on the unlock flag),
  so scrolling reliably autoplays instead of needing a manual tap.

### Changed

- **Slimmer first load**: the page no longer inlines the entire manifest into the
  SSR payload (6.7MB for liked). It sends a small first page plus the shuffle
  `seed` + `total`; the client lazy-loads the rest via `/api/feed` threading the
  same seed, so the randomized order continues with no dupes/re-shuffle.
- `/api/feed` gains additive `offset` / `limit` params (the no-param default
  contract — full mtime-desc list — is unchanged).

### Notes

- No new env vars (clean watchtower swap).
- The pre-existing cold directory-scan cost (~9s on the largest feed) is **not**
  addressed here; a persistent/longer-memo scan is queued as **0.3.2** (a
  serving-layer change with a full Range re-gate).

## 0.3.0 — randomized feed + control consolidation + autoplay polish

Feed-UI/player batch from operator feedback after 0.2.0 went live. Entirely
client/UI + page-load order — the serving layer (Range resolver, media route,
server config) is byte-unchanged.

### Frontend

- **Randomized feed (default on)**: the page feed is now shuffled server-side
  with a fresh seed per request, so every refresh yields a new order. SSR'd, so
  no reorder flash; server stays stateless. The `/api/feed` endpoint keeps its
  mtime-desc default and opt-in `?shuffle=1&seed=N` — only the page default
  changed. **Resume-to-last-index was removed** (a saved index is meaningless
  when the order reshuffles each load) — an intentional change from the SPEC §4
  resume behaviour and the §3 mtime-desc page default.
- **One control rail**: mute, loop/next, share, info, and hide now all live on a
  single right-side rail (previously split across the corners). The loop/next
  button shows the **current mode as a label** ("Loop" / "Next") plus a lit
  active state, with a brief confirmation toast on toggle.
- **Landscape fit**: object-fit is now symmetric — a portrait clip on a
  landscape display letterboxes instead of showing only its middle third (fixes
  the inverse of the 0.2.0 one-directional crop). Pure `pickFit`, guarded by
  `fit.test`; portrait-on-portrait still fills edge-to-edge.
- **Autoplay / first-frame polish**: the buffering spinner and the manual play
  button are now mutually exclusive (no more spinner behind the play glyph); a
  first-frame nudge coaxes a poster frame so a scrolled-to card never shows
  blank black; a session "playback unlocked" flag retries a transiently-rejected
  play instead of re-prompting. Muted autoplay-on-load stays gesture-free
  (criterion 3). _iOS-specific tuning verified on-device by the operator._
- **Share icon** swapped to the more visually-centered `share` glyph.

### Config

- No new env vars (clean watchtower swap — no recreate needed).

## 0.2.0 — feed UX + curation

Feature batch over the 0.1.0 base. All client-side except an additive caching
header — the `/srv/videos` read-only contract and the Range contract are
unchanged.

### Frontend

- **Lucide icons** replace all emoji glyphs (per-icon imports, tree-shaken,
  bundled at build → still offline-safe).
- **Hide from feed** ("trash"): per-card control (env-gated `ALLOW_HIDE`,
  default off) that hides a video client-side (localStorage), with an Undo
  toast. Never touches disk. _TODO: an auth-gated panel to manage hidden videos._
- **Windowed lazy-loading**: only a direction-biased window around the active
  card carries a real `<video src>` (caps simultaneous iOS decoders); the active
  card is always loaded. Smooth bidirectional scroll — buffers ahead, keeps the
  last few warm, and reloads previous cards on sustained back-scroll. Tunable via
  `PRELOAD_AHEAD` / `PRELOAD_BEHIND`.
- **Share / save** (Web Share API, download fallback), a **seek bar** on the
  active card (scrub → Range seek), an **autoplay-next** toggle (advance on end
  vs. loop; `AUTO_ADVANCE` default, persisted), and a **filename/info overlay**
  toggle — surfaced via a right-side action rail.
- **Adaptive object-fit**: off-aspect (wider-than-viewport) clips letterbox
  instead of middle-cropping; portrait content still fills edge-to-edge.

### Backend

- Additive `Cache-Control: private, max-age=3600` on `/api/media/<name>` so the
  windowed feed reuses bytes on scroll-back. Purely additive — the
  `206`/`Content-Range`/`416`/HEAD Range contract is byte-identical (guarded by a
  new `range.test` case).

### Config

- New env: `ALLOW_HIDE`, `PRELOAD_AHEAD` (3), `PRELOAD_BEHIND` (2),
  `AUTO_ADVANCE` — all optional with documented defaults.

## 0.1.0 — initial release

First cut: an iOS-first vertical video feed serving UI + video bytes from one
self-contained adapter-node image.

### Backend

- Range-correct `GET|HEAD /api/media/<name>` — `206` + `Content-Range` +
  `Accept-Ranges`, `416` on unsatisfiable, suffix/open/closed ranges, HEAD
  mirrors GET with no body. Streamed (never buffered); path-traversal safe.
- `GET /api/feed` — directory-scan manifest (`name`/`url`/`size`/`mtime`/`type`),
  mtime-desc, deterministic `?shuffle=1&seed=N`, ~10s scan memoization.
- `GET /api/healthz`, templated `GET /manifest.webmanifest` (branded by
  `FEED_NAME`).
- Env config (`VIDEO_DIR`, `FEED_NAME`, `IGNORE_HIDDEN`, `PORT`, `HOST`);
  dotfile/`.partial` filtering; `.mp4/.mov/.webm/.m4v`.
- Unit tests guarding the Range resolver, the HTTP contract, the scan filters,
  and path-traversal rejection.

### Frontend

- Svelte 5 iOS feed: `muted`+`playsinline` autoplay, `100dvh`/`100svh`
  scroll-snap (no `100vh`), single IntersectionObserver one-at-a-time playback,
  tap-to-play fallback, reactive preload window, mute toggle with audio unlock,
  optional resume, desktop keyboard controls.
- Installable PWA (standalone, portrait, per-instance home-screen name);
  placeholder icons.

### Build / CI

- Multi-stage `node:20-alpine` Dockerfile (adapter-node, non-root, `VOLUME
/srv/videos`).
- GitLab CI: `verify → build → notification`; Kaniko build with branch tagging
  (`main` → `:latest`/`:$VERSION`/`:$SHA`, `dev` → `:dev`/`:$SHA`); version-tag
  guard; Discord notifications.
