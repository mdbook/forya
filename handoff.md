# handoff.md — forya

Gotchas, decisions, and load-bearing context that aren't obvious from the code.
Add to this when you discover something painful so the next agent doesn't
re-derive it.

## Crop cap + GIF pause (v0.15.0)

**`MAX_COVER_CROP` is the ONE crop knob and it is an operator dial.** The old pair of hand-tuned
ratios (`1.8` video ≈ 44% crop, `1.4` gallery ≈ 28%) is gone; there is a single cap, default
**0.10**, and `MAX_COVER_RATIO = 1/(1-cap)` is _derived_. `cover` is chosen iff `1/R ≤ r ≤ R`, so
at either boundary the crop is exactly the cap — the bound is tight, not approximate.

- **Set it at runtime, not build time**: `MAX_COVER_CROP` env → `config` → `FeedSettings` → Feed
  derives the ratio ONCE and threads it to every `pickFit` call site. Compose change + container
  cycle, **no rebuild**. Clamped `[0, 0.9]`: **at cap ≥ 1 the derived ratio is infinite, so nothing
  ever letterboxes and the cap silently stops existing** — the worst failure mode for a knob like
  this, hence the clamp.
- **`pickFit`'s `maxCoverRatio` is REQUIRED on purpose.** It used to default to `MAX_COVER_RATIO`,
  which was correct while that constant _was_ the truth. Once the cap became a dial, a defaulted
  arg meant a new call site would silently pin itself to 0.10 forever and **nothing would fail**.
  Requiring it puts the guarantee in `tsc`. `MAX_COVER_RATIO` is now the **fallback default, never
  the effective value** — use it only where no settings are reachable.
- **Picking a number**: a standard 9:16 clip needs ≈18% (9:19.5 phone), 20% (9:20), 24% (9:21) to
  stay full-bleed, so **0.18–0.20 is device-dependent** and ~**0.24** covers all common phones.
  Photos/squares need ~38–54% and letterbox at any sane cap — which is the intent.

**GIF pause has a known, accepted ceiling.** There is no pause API for an animated GIF in `<img>`,
so pausing overlays a canvas snapshot. The `<img>` keeps animating underneath ⇒ **freeze is exact,
resume jumps to the live position.** Fixing that means owning a GIF decoder; not worth a dependency
for a pause button. A letterboxed GIF needs TWO snapshots (frame + blurred bg-fill), drawn from the
same `<img>` in the same effect run so they can never show different moments. If the GIF has not
decoded yet the canvas stays transparent and the pause appears not to take — it recovers on a
**re-tap**, not on its own.

**The pause TRIGGER is has-audio OR has-gif, deliberately not every gallery.** The ♪ chip only
renders `{#if hasAudio}`, so a plain photo gallery would pause **invisibly** — and since `paused`
also gates the auto-cycle, it would silently halt autoscroll with nothing on screen explaining why.

## Library layout (v0.14.0): the reader is layout-agnostic

forya's scanner reads **flat AND structured** layouts, per item, permanently — the operator chose
"support both, don't force a migration" (`library-layout` design). Load-bearing points:

- **Grouping key ≠ identity key.** A gallery's frames are UNIONED by the bare `<id>` (the grouping key)
  across every layout, deduped by 2-digit index (nested-wins). But a VIDEO's identity is its full
  basename `<id>.<ext>`, NOT the bare id — do NOT "unify" them, or every video's starred/hidden/share
  record re-keys and orphans (a real review catch, #1777). A video and a same-`<id>` gallery are two
  distinct items by design.
- **Public frame name is normalized to the flat form** `<id>_NN.<ext>` even when the file physically
  lives at `galleries/<id>/NN.<ext>`. That keeps the URL/identity layout-independent; the serve side
  (`resolveMediaCandidates` in `videos.ts`) maps the normalized name back to the bytes via a bounded,
  root-FIRST, containment-checked probe. Root-first matters: a flat feed resolves on the first lstat =
  zero regression.
- **Auto-detect, no config knob.** The scanner descends `galleries/`/`videos/` only if those dirents
  exist, so a pure-flat feed does one readdir and pays nothing (the 0.7.0 cheap-scan is preserved — the
  favorite tripwire). There is deliberately NO `LAYOUT=` env.
- **Cheap-scan is load-bearing, so classification stays by EXTENSION, not content-sniff.** Sniffing a
  container's magic bytes = a per-file read = exactly the I/O the readdir-only scan avoids. If gallery-dl
  ext-drift ever drops a file, the fix is sniff-ONLY-unrecognized-ext (a bounded fast-follow), not a full
  sniff.
- **Fast-follow deferred (not in 0.14.0):** content-sniff for ext-drift. Nested WRITE support + the
  flat→nested migration runbook are ingester-side + operator-scheduled. (Posters for clips in `videos/`
  landed in 0.19.0: both poster routes use `lstatMediaFile`, the same probe as the media route.)
- **`lstat` alone does not contain a nested layout (0.19.0).** It inspects only the last path component,
  so a linked `videos/` or `galleries/<id>/` folder led out of the library. `lstatMediaFile` also compares
  real paths, but only for candidates below the root: a flat library pays no extra fs call.

## Why this rewrite exists

forya replaces `erin` (`mosswill/erin`, a Caddy file-server + React feed) which
was buggy on iOS Safari. Every bug was in the feed/serving layer:

- **No `muted` + `playsinline`** → iOS rejects autoplay outright.
- **`100vh`** instead of `100dvh`/`100svh` → layout breaks under Safari's
  dynamic toolbar (content hidden behind it / a gap appears).
- **Scroll-snap + play/pause mis-orchestrated** → many videos decoding at once,
  jank, audio bleed.
- **HTTP Range mishandled** → scrubbing/seek fails.

So forya is fundamentally **an iOS-tuned feed UI over a thin, Range-correct
serving backend.** The upstream importer that fills `VIDEO_DIR` is unchanged —
forya only replaces the serving/feed layer, so the old feed stays a hot
rollback.

## Load-bearing decisions

- **HTTP Range is the whole point.** `src/lib/server/videos.ts` keeps the byte
  math in a pure `resolveRange(header, size)` so it's unit-testable; the
  `/api/media/[name]` route is a thin wrapper that streams via
  `fs.createReadStream(path, { start, end })` (inclusive `end`, matches HTTP).
  `tests/range.test.ts` guards both the pure resolver and the real HTTP
  contract. **A Range request must never be served as a full `200`.**
- **HEAD mirrors GET.** The acceptance probe is `curl -sI -r 0-1`, which is a
  **HEAD** with a Range — it must return `206` + `Content-Range` (no body), not
  a `200`. The first implementation had HEAD ignoring Range; the live probe
  caught it (the unit tests, which only ranged GET, did not). Lesson: probe the
  real HTTP contract, not just the pure function.
- **adapter-node, not adapter-static.** One Node process serves UI + bytes. The
  runtime Docker stage **must** copy `node_modules` (adapter-node needs them);
  don't "optimize" that away. Runs non-root (`USER node`).
- **Healthchecks/probes must target `127.0.0.1`, not `localhost`.** The runtime
  image has busybox `wget`, so a compose healthcheck can use it — but busybox
  resolves `localhost` to `::1` (IPv6) first, while adapter-node binds IPv4
  `0.0.0.0` only, so `wget http://localhost:3000/api/healthz` gets connection
  refused _inside the container_. Use `http://127.0.0.1:3000/api/healthz`. (Same
  trap for any IPv6-preferring probe client.)
- **`config.ts` reads `process.env`, not `$env/dynamic/private`.** With
  adapter-node, `process.env` _is_ the runtime source that `$env/dynamic/private`
  proxies — equivalent at runtime, still read-at-runtime (not baked at build).
  We use `process.env` because `$env/dynamic/private` is a build-time snapshot
  under vitest, which made the `/api/media` route impossible to integration-test
  (couldn't set `VIDEO_DIR`). Reading `process.env` keeps the load-bearing Range
  route fully integration-tested — which is exactly what caught the HEAD trap
  above. Don't "fix" it back to `$env` without solving the test-env problem.
- **The feed is source-virtualized by a windowed loader (0.2.0).**
  `Feed.windowState` keeps a real `<video src>` only on cards inside a
  direction-biased window `[active − behind, active + ahead]` (defaults 2/3,
  tunable via `PRELOAD_BEHIND`/`PRELOAD_AHEAD`); off-window cards are srcless
  placeholders and `VideoCard` calls `video.load()` on exit to **release the iOS
  decoder**. The active card (`d === 0`) is _always_ live, so a `j`/`k` jump or
  fast scroll to any index force-loads and plays it — never a srcless active
  card. Scrolling up swaps ahead/behind so sustained back-scroll loads the
  previously-uncached cards. Preload gradient inside the window: active + the
  immediate neighbour in the travel direction get `auto`, the rest `metadata`.
  (Superseded the 0.1.0 `preloadFor` "+1 warmer" metadata window.)
  - **0.3.1 — virtualized at the MOUNT level, not just `src`.** The window logic
    moved to a pure `src/lib/window.ts` `feedWindow()` (guarded by
    `tests/window.test.ts`, incl. the active-always-live invariant). `Feed` now
    only **mounts** the heavy `VideoCard` for `live` cards; off-window cards
    render a cheap `.card-rest` placeholder (no `<video>`, no effects). This was
    the black-screen fix: the old code mounted a `<video>` component for _every_
    item, so a 12k-file feed instantiated ~12k players and blew mobile Safari's
    memory. Leaving the window now **unmounts** the player (removing the
    `<video>` releases the decoder; `VideoCard.onDestroy` also pause+load()s to
    make it explicit) — which **supersedes the 0.3.0 `src`/decoder hysteresis**
    (removed). The `preloadBehind` window (default 2) is the back-scroll buffer
    now. `.card` cells still always render (100dvh, `data-index`, IO-observed) so
    scroll height + the single IO are intact.
- **The page feed is randomized per load; resume was removed (0.3.0).**
  `+page.server.ts` shuffles the scan with a fresh server-side seed each request
  (`seededShuffle`, reused from `videos.ts` — that file is _not_ modified). SSR'd,
  so no reorder flash; server stays stateless. This is an **intentional deviation
  from SPEC §4** (which lists a resume-to-last-index) and the **§3 page default**
  (mtime-desc): a saved index is meaningless once the order reshuffles each visit,
  so `stores/seen.ts` and the resume/`saveSeen` wiring were deleted, not left
  dangling. **`/api/feed` is unchanged** — still mtime-desc by default with opt-in
  `?shuffle=1&seed=N`; only the page default changed. `hidden.ts` filters by
  filename, so hides still work post-shuffle.
  - **0.3.1 lazy-load.** The page no longer inlines the whole manifest (6.7MB on
    liked) into the SSR payload — it sends only the first page (`FIRST_PAGE` = 24)
    plus `seed` + `total`. `Feed` lazy-loads the rest near the scroll tail via
    `/api/feed?shuffle=1&seed=<same>&after=<last name>&limit` (additive params; the
    no-param default contract is untouched). Threading the **same seed** makes
    `seededShuffle` deterministic, so each page continues the same order (client
    dedupes by name).
  - **0.19.0 stable order.** `seededShuffle` sorts by a per-item hash of seed and name,
    and pages continue after a NAME, not an offset. Don't go back to Fisher-Yates or
    `offset` in the client: with either, one clip added, removed or hidden mid-session
    shifts the rest and causes repeats and gaps. A new clip that sorts before the cursor
    shows on the next page load.
- **Scan cache: dir-mtime invalidation + single-flight (0.3.2).** `scanVideos`
  caches the directory walk in-process and invalidates it by the **directory's
  mtime**, not a wall-clock TTL. The old ~10s TTL was _shorter_ than the largest
  feed's ~9–13s scan, so it was born expired and re-scanned almost every request
  (liked's ~9s cold load). A directory's mtime bumps on entry add/remove/rename —
  exactly when the manifest changes, including the `.partial → final` rename — so
  a stable dir scans **once** then serves instantly; a cheap `stat` per request
  validates freshness. Concurrent requests **single-flight** (shared `inflight`
  promise, registered synchronously before the first `await`, cleared on settle
  so a failed scan retries rather than poisons) — a 3× burst no longer stacks to
  35–41s. **In-memory only** — no new env, no writable volume, stateless image
  (one cold scan per deploy is fine). **Edge:** a file changed in place _without_
  an add/remove/rename won't bump the dir mtime → stale sort order until the next
  entry change; negligible for write-once downloads. **Escape hatch** if a mount
  ever fails to propagate entry changes to the dir mtime: swap the mtime key for
  a names-only readdir fingerprint (count + hash, mtime-independent) — not built,
  but the drop-in replacement. The `resolveRange`/Range surface of `videos.ts` is
  untouched by all of this (0.3.2 changed only the scan/cache block).
  - **0.19.0: the key is the mtime of EVERY walked directory**, not only the root. A
    dir's mtime does not move when a subdir's entries change, so files landing in
    `videos/`, `galleries/` or `galleries/<id>/` stayed invisible. Cost: one background
    `stat` per walked dir per revalidate, still a single one for a flat library.
  - **0.7.0 — serve-stale feed + readdir-only scan (supersedes the request-path
    scan above).** Cold `/api/feed` on liked was ~24s because the scan did one
    `fsp.stat` **per file** (12k files × a CIFS round-trip), on the request path. A
    bare `readdir` of the same dir is ~1.2s (SMB returns dir attrs inline with the
    enumeration), so the per-file stats were the whole cost. Three things changed,
    **all in the scan subsystem of `videos.ts` — the Range/byte-serve functions
    stayed byte-identical** (review verified per-function sha256):
    - **The request path never scans.** New `getFeed()` is what `/api/feed` and SSR
      call (NOT `scanVideos` — that's now the background worker). It returns the
      last-known-good manifest from memory instantly and only schedules a background
      revalidate when due (still single-flight; throttled to `REVALIDATE_INTERVAL_MS`
      = 30s). A cold container with no manifest returns `{ items: [], warming: true }`;
      `+page.svelte` renders a brief warming screen and `invalidateAll()`-polls until
      the first background scan lands (~1–2s). **No persistence, no `DATA_DIR`, no
      compose change** — warming makes restart-cold a ~1s screen, not a 24s block.
    - **Readdir-only on poster-off feeds (Approach B).** `doScan(..., cheap)` skips
      the per-file stat when `config.dataDir === ''` (the big liked/favorite feeds):
      `size`/`mtime` are left undefined. Nothing there reads them — posters are off
      (no meta cache key) and the UI always shuffles (mtime order is discarded). The
      poster feed (best, `DATA_DIR` set) keeps the full stat because `mtime` IS its
      poster cache key. `FeedItem.size`/`mtime` are now **optional**.
    - **Base order is name-asc, not mtime-desc** (the per-file stat that mtime-desc
      needed is gone). A stable total order over unique filenames keeps SSR +
      `/api/feed` seeded-shuffle paging coherent. Updates the 0.3.0 note above:
      `/api/feed`'s default order is now name-asc (it's our API; no external
      consumer depends on mtime-desc).
    - **Info-overlay size is lazy.** With `size` off the manifest on the big feeds,
      the info panel fetches it for the **single open card** via `HEAD /api/media`
      (`Content-Length` = file size) — one request, on demand, never a scan
      (`Feed.svelte` `ensureInfoSize`). The poster feed keeps the manifest `size`.
- **Posters + metadata: forya's FIRST writable state, fully opt-in (0.5).** The
  whole subsystem is gated on **`DATA_DIR`**: unset (`config.dataDir === ''`) →
  no ffmpeg/ffprobe ever spawns, nothing is written anywhere, the manifest +
  every `/api` response is byte-identical, and `/api/poster` 204s. Containment
  keys on the **env var**, never on whether `/data` exists — proved by a
  hard-test (`tests/dataCache.test.ts`: spies assert zero fs calls when disabled
  even with a writable data dir present). forya writes **only** under `DATA_DIR`;
  `/srv/videos` stays `:ro`. Pieces: `dataCache.ts` (atomic tmp+rename, name+mtime
  key like the scan cache, validate-before-serve, never an empty/0-byte artifact);
  `probe.ts` (ffprobe → width/height/duration, additively enriched onto the sent
  PAGE only — `enrichItems` is identity when off, layered ON TOP of `scanVideos`,
  so the Range core is byte-unchanged); `poster.ts` (ffmpeg → one ~0.5s mjpeg
  frame, `isJpeg` SOI..EOI validate); `worker.ts` (the generator — concurrency 1,
  single-flight by name+mtime, bounded, **fire-and-forget so ffmpeg is NEVER
  awaited on a request/Range path**, kicked lazily by `/api/poster` on a cache
  miss, no boot bulk-encode); `nicedExec.ts` (`nice -n 19` + best-effort
  `ionice -c3` that **degrades to nice-only** if ionice is absent — no util-linux
  dep). ffprobe/ffmpeg are behind injectable runner seams so tests mock them
  (CI needs no ffmpeg). The ONLY serving-four touch is the additive `DATA_DIR`
  read in `config.ts`. Image: `apk add ffmpeg` (resolved **ffmpeg 8.0.1** at the
  digest-pinned base), `VOLUME /data` owned by `node` (named volume inherits it;
  a bind mount is chowned 1000:1000 by the operator). Deploy sets `DATA_DIR` +
  the volume via `update.sh` (a new env var → recreate, not a watchtower swap).
- **Object-fit is symmetric (0.3.0).** `src/lib/fit.ts` `pickFit(vw, vh,
viewportAR)` is pure (guarded by `tests/fit.test.ts`): it letterboxes
  (`contain`) once the clip/viewport aspect ratios diverge past `MAX_COVER_RATIO`
  (1.8) in **either** direction — landscape-on-portrait _and_ portrait-on-
  landscape (the latter was the 0.3.0 "middle-third on a desktop" bug; the 0.2.0
  rule only caught the former). Normal portrait-on-portrait stays `cover`.
  `VideoCard` derives `fit` reactively from intrinsic dims + a `viewportAR` prop
  that `Feed` updates on resize/orientation, so it re-fits on rotate.
- **Hiding ("trash") is client-side only — `VIDEO_DIR` stays `:ro`.** The hide
  control (`ALLOW_HIDE`, default off) adds the filename to a per-`FEED_NAME`
  localStorage set (`stores/hidden.ts`); `Feed` renders through the pure
  `applyHidden` filter. It **never deletes, moves, or writes** anything — the
  read-only input contract is intact, no `:rw` remount needed. Reversible via the
  Undo toast (so no confirm dialog). The hidden set is per-device.
- **Media responses carry `Cache-Control: private, max-age=3600` (0.2.0).**
  Additive only — it lets the windowed feed reuse already-fetched bytes on
  scroll-back without a revalidation round-trip. It does **not** touch the Range
  branch logic; `private` because instances sit behind per-user forward-auth
  (never a shared proxy cache). A `range.test` case asserts it doesn't perturb
  the 206/200/HEAD responses.
- **One IntersectionObserver, one active video.** `Feed.svelte` owns the only
  IO (threshold ~0.6, root = the scroll container). The entering card becomes
  `activeIndex`; cards receive `active={i === activeIndex}` and play/pause off
  that — they never observe themselves. `grep -rn 'new IntersectionObserver'
src` should return exactly one hit.
- **`forya` is operator-overridable.** The name isn't load-bearing anywhere
  `FEED_NAME` belongs. A rename is a find/replace; don't hardcode `forya` into
  serving/feed logic.

## 0.17.0 — volume slider (hover-reveal off the mute button)

A native `<input type="range">` for playback level, revealed by hovering the rail's mute
button. Deliberately a thin layer ON TOP of the audio machine, not a change to it.

- **`volume` is orthogonal to `muted`, and that separation is the whole safety argument.**
  `muted` is the iOS bless / audibility gate (`assertActiveAudio`, `blessPool`) and is
  load-bearing; the slider never writes it. So the cure's in-gesture tap-to-unmute path is
  byte-identical at any level, and no volume change can mint, spend or lose a bless. Keep it
  that way — routing audio through anything stateful (a Web Audio gain node, say) to make
  volume work on iOS would put a graph in front of every pooled `<video>` and break the
  per-element grant model the whole play machine rests on. That trade is not worth it.
- **iOS/iPadOS Safari makes `HTMLMediaElement.volume` READ-ONLY** — the assignment is silently
  ignored and it reads back 1, by WebKit policy (volume belongs to the hardware buttons). A
  volume slider is therefore inert on forya's primary platform. `volumeIsSettable()`
  (`src/lib/volume.ts`) **probes** for this — sets `.volume = 0.5` on a detached `<audio>` and
  reads it back — rather than sniffing the UA, so it cannot go stale if WebKit changes its
  mind, and it isn't fooled by desktop browsers spoofing iOS strings. False → the rail omits
  the control entirely.
- **Two gates, two distinct cases — both are needed.** The JS probe covers _volume isn't
  settable_ (iOS). The `@media (hover: none)` rule covers _volume IS settable but there's no
  hover_ (touch Android), where a hover-revealed control would otherwise be visible-space-but-
  unopenable. Removing either one reintroduces a dead control on one platform.
- Revealed on `:hover` **or** `:focus-within` of the group wrapping button+slider — the group,
  not the button, because the slider sits directly above it and a button-only hover target
  would flicker shut as the cursor moved onto the slider. Hidden state is `opacity: 0` +
  `pointer-events: none` rather than `display: none`, so it keeps its place in the tab order
  and can be focused into view; the touch case uses `display: none` precisely because there a
  control nothing can open should not be tabbable either.
- **Volume survives `src`-swaps on an element** (unlike `muted`, which iOS resets on swap and
  the recycle path re-asserts). So elements are seeded at creation and `applyVolume()` only
  has to touch the LIVE pool + gallery channel when the slider moves — there is no need for a
  third re-assert on the recycle path, and adding one would be cargo-culted from the `muted`
  line above it.
- **The slider stops ArrowUp/ArrowDown from reaching the window handler.** `onKeydown` in
  `Feed.svelte` claims both arrows to scroll the feed, `preventDefault()` included, and its
  `focusIsInteractive()` guard covers **only Space** — so a focused vertical range would
  otherwise be keyboard-dead, scrolling the feed instead of moving the thumb. The fix is local
  to the input (mirroring the seek slider's ArrowLeft/Right `stopPropagation`) rather than
  widening the guard to the arrows: rail BUTTONS do nothing with arrows natively, so guarding
  globally would only take away the feed-scroll that keyboard users have today.
- Persistence is per-`FEED_NAME` in localStorage, matching every other pref. `loadVolume`
  guards the missing key explicitly: `Number(null)` and `Number('')` are both **0**, so
  coercing straight from `getItem` would start every fresh browser silent and read as broken
  audio.

## 0.16.0 — hold-to-speed (press the left third)

Press-and-hold the **left third** of a video card → it plays at `HOLD_SPEED`; release → normal,
immediately. Rides the existing full-bleed `.tap` button rather than a new overlay, so it composes
with the tap/double-tap gesture stack instead of layering another hit target over it.

- **`HOLD_SPEED = 2` is an ASSUMPTION, not a spec.** The originating ticket asked for "_x speed_"
  and never named the number; 2× is the TikTok/YouTube hold-to-speed standard. It is one exported
  constant in `src/lib/playback.ts` and one test line — changing it is a two-line diff.
- **The zone is rect-relative** (`inSpeedZone`, pure + tested): a third of the _card's own_ width,
  so it survives rotate/desktop with no hardcoded px. Centre and right thirds stay free for future
  gestures — that split is the ticket's, don't quietly widen it to the whole card.
- **A hold must not also toggle play/pause.** `click` fires on release, so the release that ends a
  hold is swallowed (`suppressClick`, cleared on the next `pointerdown` so a cancelled hold can
  never eat a later genuine tap).
- **Never strand a clip fast.** Restore runs on `pointerup`/`pointercancel`/`pointerleave` AND on
  the card's `onDestroy` (auto-advance can unmount the card mid-hold, and no pointerup then reaches
  the dead button). Feed restores the **remembered** element, not the currently-active one — an
  auto-advance mid-hold would otherwise reset the wrong card and leave the old pooled element at
  2× for whatever clip it gets recycled onto. **And the guarantee does not rest on the gesture at
  all**: the pool's src-recycle path resets `playbackRate = 1` next to its `muted = true`
  re-assert, so a recycled element self-heals whatever the pointers did. That backstop is
  load-bearing, not belt-and-braces — `heldVideo` is a single slot, so a MULTITOUCH hold spanning
  an active-card change (finger1 holds A, the feed advances, finger2 holds B) overwrites it and
  nothing else would ever restore A's element. Nothing else in the app writes a playback rate, so
  the recycle reset is the only floor there is. Don't drop it while "the gesture already
  restores" — that reasoning is exactly what the multitouch case breaks (review, 0.16.0).
- **A drag from the left third is a scroll, not a hold** (`movedTooFar`, 10px slop). `pointercancel`
  covers the scroll takeover on iOS but not always before the 200ms timer, so the slop is the guard
  that actually holds.
- Same pointer path serves mouse press-hold on desktop — no touch/mouse fork.
- Verify on-device with `DEBUG_PLAYBACK=1` (the on-screen playback overlay).

## 0.13.0 — reddit galleries (base36 ids + single-image posts + gif)

reddit-sync (a sibling ingester) writes reddit photo saves under the same on-disk shape as
tiktok-sync, but reddit's data has three shapes forya's TikTok-tuned scanner didn't read. All
three fixes are in `src/lib/server/videos.ts` (the dir scan) ONLY — no Feed / ImageCarousel /
types / share change; the render layer already handled everything (a 1-frame gallery already
ships for TikTok 1-image posts, and `ImageCarousel` drops its nav chrome for `frames.length < 2`).

- **AC-1 — base36 gallery ids.** `FRAME_RE` stem relaxed `\d+` → `[a-z0-9]+`. The FRAME NUMBER
  stays strict `_\d{2}` — base36 has no `_`, so the `_NN` suffix (not the id's digit-class) is what
  disambiguates a frame. numeric ⊂ base36, so TikTok grouping is byte-identical (a regression test
  proves it, and review counted `+0/-0` on the real liked/best/favorite dirs). Path traversal is
  still guarded independently by `safeMediaPath` — `[a-z0-9]` can't smuggle a `/`/`\`/`.`.
- **AC-2 — single-image posts.** New `SINGLE_IMAGE_RE = /^([a-z0-9]+)\.(img-ext)$/i`: a bare
  `<id>.<ext>` with no `_NN` becomes a single-frame gallery (reddit's dominant shape — 455 of the
  1900-file fixture). Disjoint from `FRAME_RE` by construction (the `[a-z0-9]+` stem can't cross the
  `_`, so a frame name never matches this and a bare name never matches `FRAME_RE`). An id with BOTH
  a bare image and `_NN` frames → the multi-frame set wins, the bare image is dropped (no duplicate).
  This changes behavior for ANY bare image in ANY feed — SAFE because forya's posters live under
  `DATA_DIR/posters` (`poster.ts`), NOT the scanned `:ro` VIDEO_DIR, and TikTok never writes a bare
  image (always `_NN`); review proved zero stray-image surfacing on the real dirs.
- **AC-3 — gif.** `.gif` → `image/gif` in `MIME_BY_EXT` + the `FRAME_RE` and `SINGLE_IMAGE_RE` ext
  sets. Browsers render gif natively in `<img>` (no transcode); operator device-verified
  gif-in-carousel on-device.
- **AUDIO_RE stays `\d+`** (a DECISION, not an oversight): only TikTok posts carry a soundtrack and
  TikTok ids are numeric; reddit galleries have no audio. Single-frame galleries carry no audio.

Ships in lockstep with reddit-sync's ingester (`dev-initial`), which was frozen (RED-held on the
read-side contract) until this deployed. **Known follow-up (post-0.13.0, NOT a regression):** the
desktop/wide-aspect crop heuristic still sometimes cuts content — pre-existing 0.11.0 crop-arc
behavior, flagged at the v0.13.0 device-verify; queued for triage.

## 0.12.0 — gallery-audio pause + trackpad wheel + ?debug=1 overlay

Fast-follow to 0.11.0's gallery audio. All in Feed.svelte + ImageCarousel; server/types/pool untouched.

- **Pause (Feed.svelte).** `galleryPaused` folds into the ONE `assertGalleryAudio` gate
  (`… && !galleryPaused`) — purely restrictive, so it can only ADD a mute, never unmute.
  The channel is NEVER `pause()`d (mute-only) so the per-element iOS route grant survives;
  resume is a D-safe unmute. The toggle is DEFERRED past the double-tap window
  (`scheduleGalleryPauseToggle`, SEQ_WINDOW_MS): a double-tap is a LIKE and cancels it
  (`cancelGalleryPauseToggle`), so a like never blips the audio, and the bless-edge
  double-tap ends liked+AUDIBLE. Per-card: persists across carousel frame-swipes, resets on
  card-change (IO active-flip). ♪ chip dims via the `paused` prop. Video pool byte-untouched;
  A2DP exactly-one-audible preserved. (Opus cure-safety audit clean; device-GREEN.)
- **Trackpad (ImageCarousel).** A non-passive `wheel` listener: CONTINUOUS live-track —
  `wheelPx` follows horizontal `deltaX` in real time (added to the track transform, a
  `.wheeling` class kills the transition), CLAMPED to ±one image width so a flick's ~0.5-1s
  momentum tail can only ever move one image. NO lock (the first cut used an
  accumulate→step→lock that the momentum tail starved, dropping back-to-back swipes until a
  click — #1578; the continuous model has no stuck state). `settleWheel` mirrors the
  finger-drag's far-OR-flick: it snaps on a ~160ms idle gap by distance OR peak velocity, so
  a decisive-but-short flick still commits one page even when the net offset is small (#1591,
  the v3 velocity/intent-commit tune — device-GREEN "decent on desktop"). `preventDefault`
  suppresses the browser history-swipe; bails during a finger-drag. deltaX sign → next/prev
  is device-tuned (natural-scroll).
- **?debug=1 (Feed.svelte).** `debugOn = settings.debugPlayback || debugForced`, where
  `debugForced` is read once at mount from `location.search` (SSR-safe). The env→settings
  path is code-correct; this override just sidesteps an SSR/PWA-cached bundle so the overlay
  (gaud/snd) is reliably enable-able for device-verify.

## 0.11.0 — gallery audio (+ crop refinement)

Round-3 of image galleries: the forya-side playback of a photo post's soundtrack. The load-bearing
constraint is the same one the video pool fought for weeks — do NOT let a second audio-rendering
element re-arbitrate the iOS Bluetooth (A2DP) route beside the pool.

- **The audio channel (Feed.svelte).** ONE persistent `<audio>` (`galleryAudio`), created in
  onMount (muted + loop), NOT a pool element — audio-only, zero decoder, never parked into a card,
  so a gallery still consumes no pool slot (`activeSlot() = -1`). It applies the pool's per-element
  grant model: once it has a src it plays **continuously muted** and is **never paused while it
  holds a track** — a pause drops the iOS route grant (the exact lesson behind the pool never
  pausing neighbours). Audible only when `activeGalleryHasAudio() && blessed && !muted`, via the
  single `assertGalleryAudio()` gate that every path (bless, toggleMute, onTouchEnd, drive,
  foreground) funnels through.
- **Exactly-one-audible (the A2DP invariant).** On a gallery frame `activeSlot() = -1`, so
  `driveActive` mutes EVERY pool video before its early-return, and `syncGalleryAudio()` runs AFTER
  `driveActive` in `syncPool` — so the channel's unmute can never overlap an audible pool video.
  gallery→video mutes the channel synchronously; the video unmutes async on its own `playing`
  event → silence-first either way. The two gates (`assertActiveAudio` for the pool,
  `assertGalleryAudio` for the channel) can't both yield audible because their predicates are
  mutually exclusive (a card is a video XOR a gallery).
- **Unmute deferred to the channel's `playing` event** (`onGalleryAudioPlaying`), mirroring the
  pool's `onActivePlaying`: we never unmute a just-src-swapped, not-yet-confirmed-playing element
  (`.paused` flips false synchronously on `play()`, so it is NOT a confirmed-playing signal — the
  iOS-refused path). `tapActive` blesses even on a gallery (before the `!v` guard) so a
  gallery-first user can turn on sound.
- **Server (videos.ts / types.ts).** `.m4a`→audio/mp4, `.mp3`→audio/mpeg added to the MIME table
  (served by the same Range path); `FeedItem.audio?` is attached to a gallery item IFF a bare
  `<id>.{m4a,mp3}` sits beside its `<id>_NN` frames — the disambiguator (a stray audio whose id has
  no frames is dropped, never a feed item). Prefer `.m4a` on a tie. No per-file stat (stays cheap).
- **Crop refinement (fit.ts / ImageCarousel.svelte).** `GALLERY_MAX_COVER_RATIO = 1.4` (tighter
  than the video `MAX_COVER_RATIO = 1.8`), passed only by ImageCarousel via pickFit's
  `maxCoverRatio` param, so off-aspect photos letterbox instead of cover-cropping ~40%; videos keep
  1.8 and are byte-unchanged.
- **Verify.** Audio core device-PROVEN (seam clean under rapid swipe + toggleMute, no route
  glitch); crop device-verified ("cropping looks better"). Two Opus audits (code/cure-safety +
  ui/ux) folded pre-ship. Debug overlay gained a `gaud=` probe (channel audible) — pairs with
  `snd=` to make "exactly one audible" watchable (`snd ⊕ gaud`).
- **NEXT (fast-follow).** Tap-to-pause a gallery's soundtrack (shape a: mute-and-keep-playing — a
  `galleryPaused` state folded into `assertGalleryAudio`, resume is a D-safe unmute on the
  still-playing blessed channel), and a `?debug=1` client override for the debug overlay (the
  env→`settings.debugPlayback` path is code-correct end-to-end; the override sidesteps SSR/PWA
  cache so the overlay is reliably enable-able for device-verify).

## 0.10.0 — image galleries (TikTok photo posts)

Renders multi-image photo posts as swipeable carousels alongside videos. Cross-repo milestone with
`tiktok-sync` (it lays the frames on disk; forya groups + renders). **Images-only** — the gallery
soundtrack (`music.playUrl`, the orphan `<id>.m4a`/`.mp3` tiktok-sync used to delete) is a
separate follow-up milestone, gated on iOS gallery-audio-vs-the-cure-machine design.

Load-bearing:

- **Contract A (the on-disk coupling):** gallery frames are flat `<id>_NN.<ext>` (2-digit
  zero-pad carousel index, `_NN` ALWAYS incl. a 1-image post; ext jpg/jpeg/png/webp); videos stay
  `<id>.<ext>`. `videos.ts` `doScan` groups frames by bare `<id>` into one gallery `FeedItem` with
  an ordered `media[]` (`FRAME_RE`, STRICT — anything not exactly `<id>_NN.<ext>` is ignored, never
  best-effort grouped). A gallery's `name` is the bare `<id>` (one post = one unit for
  starred/hidden/share/manifest; disjoint from a video's `<id>.<ext>`). Frames are never per-file
  stat'd (a gallery carries no poster/mtime key), so cheap-scan stays cheap.
- **No pool bleed (the crown-jewel constraint):** a gallery renders `ImageCarousel`, which owns NO
  pooled `<video>`, registers NO slot, and never touches the cure machine. `syncPool` pools the
  **nearest N _videos_** (`pool.ts` `nearestVideos`, scanning outward past galleries) — NOT a
  positional ±window (round-1's bug: an all-gallery window emptied the pool → the next video
  cold-started blank). An active gallery ⇒ `activeSlot()` = -1 ⇒ `driveActive` early-returns after
  warming video neighbours; `activePaused`/the bless are untouched. On a pure-video feed
  `nearestVideos` == the old centred window, so the video path is byte-identical.
- **`ImageCarousel` gesture:** finger-follow drag (real-time transform, rubber-band at ends, snap
  by distance or flick); a genuine tap routes to Feed's `onTapGesture` (double-tap-to-like +
  burst — every video-op in it no-ops when `activeVideo()` is null). **`touch-action: manipulation`
  (NOT pan-y)** — pan-y left iOS double-tap-to-zoom on, which broke double-tap-SPAM after the first
  like and pointercancelled in-progress swipes (#1442). No h-scroll ancestor, so `manipulation`
  keeps the JS h-drag ours + the feed's vertical pan; matches VideoCard's tap target. A
  pointercancel COMMITS the swipe (spurious cancel shouldn't revert a real swipe); the deactivate
  reset is guarded on `!dragging` (a transient IO active-flip can't abort a live drag).
- **I2 (frames serve securely):** frames go through the same `/api/media` → `serve()` path
  (`safeMediaPath` + lstat-symlink-reject + Range) as videos; image MIME added to `mimeFromExt`.
  Full-carousel share: the token mints on the bare `<id>`; `/share/<token>` renders a JS-free CSS
  scroll-snap rail of all frames; each frame is served token-scoped via `?f=<frame>`, allowlisted
  by the pure `pickGalleryFrame()` to THAT gallery's own `media[]` (a token can't serve another
  gallery's frames or traverse). A stale round-1 token (minted on the cover-frame name) or a
  warming manifest → a `retryPage` (meta-refresh), never a broken `<video>` page.

## 0.9.0 — favorites view (/liked) + long-press entry + SSR-seeded heart

Gotchas:

- **The favorites view (`/liked`) reuses `<Feed>`** over the starred-filtered manifest, newest-
  liked-first (`readStarredOrdered`, reversed). The whole list is sent up front
  (`total = items.length`) so the client never lazy-fetches the MAIN feed; the `likedView` prop
  gates the back chevron + the "♥ Favorites" chip and DISABLES the long-press entry. It sources the
  in-memory manifest + `starred.json` only — NO new CIFS scan (the ~30ms cheap-scan stays clean).
- **`starred.json` now preserves INSERTION order** (`persist` dropped the `.sort()`); `readStarred`
  still sorts for the GET seed, `readStarredOrdered` preserves order for the view (reversed =
  newest-liked-first). An idempotent re-PUT is a Set no-op (no reorder).
- **The rail heart is the SOLE liked-indicator** (an on-card badge was tried + removed). It is
  SSR-seeded at component INIT (`untrack`-wrapped, from the `starred` page-load prop) so filled
  hearts paint on the first frame including SSR — no empty→filled flash on reload.
- **Long-press-to-open uses a MODULE-LEVEL suppress flag** (`ActionRail` `<script module>`,
  `suppressNextHeartTap`): the long-press navigates while the pointer is still down, so the trailing
  click lands on the NEXT view's heart (a DIFFERENT component instance) and would unstar it. The
  module flag survives the route change + the fresh instance, swallowing exactly that one click;
  it's cleared by any fresh press. Do NOT move it back to per-instance state — that reintroduces the
  unlike bug (#1344).

## 0.8.7 — play-overlay external-control sync (activeShowPlay)

Gotcha:

- **The play-button overlay reads `activeShowPlay`, NOT `activePaused`.** `activePaused` is the
  cure's synchronous play-INTENT (Feed.svelte:811), set only in tap/gesture handlers — it does
  NOT observe external media-key play/pause (BT button, AirPods, lock screen), which iOS routes
  to the active `<video>`. `activeShowPlay` is a SEPARATE overlay-display var driven by
  active-slot-gated `play`/`pause` listeners (rAF-coalesced), so the overlay tracks every
  source. **Keep them distinct:** never bind the overlay back to `activePaused` (loses external
  sync), and never drive `activePaused` from raw play/pause events (mis-fires the cure's
  reconcile → the M6 black-flicker, :811). Double-tap-to-like shows the same brief overlay flash
  as before (both vars flip true→false across the inter-tap gap; masked by the heart-burst) —
  gesture-suppression (suppress while `inLikeSeq`, trailing settled read) is the fast-follow if
  it's ever disliked.

## 0.8.6 — recycle wrong-fit flash (applyFit `useElementDims`)

Extends the 0.8.2 element-dims fit. Gotcha:

- **On a pool RECYCLE the `<video>` still holds the OUTGOING clip's
  `videoWidth/Height`** — reassigning `src` does not empty the element synchronously — so
  `applyFit(v, item)` trusting `v.videoWidth` painted a transient wrong fit (cover/contain
  inverted on orientation-heterogeneous neighbours) until `loadedmetadata`. The recycle
  path now calls `applyFit(v, item, /* useElementDims */ false)` to force the incoming
  clip's MANIFEST dims; the active-card and rotation re-fits keep the default (real, loaded
  dims). **If you add a new `applyFit` caller, decide deliberately:** a PRE-`src`-load call
  must pass `false` (element dims are stale/outgoing); a post-`loadedmetadata` call keeps
  the default.

## 0.8.5 — cache-key correctness (scan-cache `cheap` + poster mtime)

Two keying bugs from the post-0.8.4 adversarial review (#2, #3). Gotchas:

- **Any in-process scan-cache key MUST include `cheap`.** `cheap` selects the output
  SHAPE (readdir-only vs full-stat size+mtime). The key lives at THREE sites (scanVideos
  / scheduleRevalidate / getFeed); they are now funnelled through one `scanKey()` helper
  so a future edit cannot fix one site and desync the others (which would silently serve
  a stale-shape cache). A test must exercise BOTH shapes against ONE dir WITHOUT
  `clearScanCache` between scans to catch cross-shape bleed — clearing hides the bug.
- **Poster/meta storage is keyed on the file's authoritative `lstat` mtime, not the
  client `?v=`.** `/api/poster` writes via `enqueueGeneration(name, mtimeMs, ...)`; the
  scan/probe read path (`probe.ts` reads `readMeta(name, it.mtime)`) and the unauth
  `/share/<token>/poster` route both read under that same file mtime. The `?v=` query
  param is only the SERVE-attempt fast-path key, never the storage key — generating
  under it broke on re-encoded clips (write-key not equal to read-key → permanent miss
  → CLS + imageless share cards).

## 0.8.4 — share links (scheme B capability tokens + OG link-card + storage gate)

A per-clip, off-LAN share link. Load-bearing context the code alone won't tell you:

- **Scheme B (stored capability tokens), NOT stateless HMAC.** A token is 32 random
  bytes (base64url) stored in `share.json` (mirror of `starred.json`/`hidden.json`:
  atomic write, serialized queue, in-mem cache, DATA_DIR-gated, never throws). Mint
  dedups per `(owner, name)` → a clip's link is durable; revoke = delete the row; no
  signing secret to rotate. Chosen over HMAC because the operator wanted durable links
  AND clean per-link revoke (the rotation trilemma — stateless, rotate-safe, and
  revocable: pick two; only stored tokens give revoke plus durable links).
- **`/share/*` is the ONLY unauthenticated surface, via Authentik not Caddy.** The
  `forya-liked` provider has `skip_path_regex = ^/share/` (operator-set in the UI; the
  MCP PATCH is classifier-blocked as SSO-weakening). The mint (`/api/share/<name>`)
  stays gated — bypassing it would let anyone mint. Validate after any auth change:
  `/share/<bogus>`→404 (reaches upstream), `/` + `/api/feed`→302→auth (gate intact).
- **The OG link-card is REQUIRED, not polish.** Without Open Graph meta on the player
  page, iOS's share sheet treats the page's `<video>` as the payload and shares the raw
  `.mp4` FILE, not the link. The fix is `og:type=video.other` + a STATIC `og:title` +
  `og:url`/`og:image`/`og:video` + `twitter:card`, plus dropping the `.mp4` filename
  from `navigator.share({title})`. Verified on-device: link card + a rich Discord embed.
- **`og:image` needs its own unauth route — and it MUST be cache-read-only.** The
  gated `/api/poster` route is unreachable to the (unauthenticated) iOS link crawler,
  so `og:image` points at `/share/<token>/poster`. That route reads the poster cache ONLY
  and NEVER calls `enqueueGeneration` — an unauth surface must not be able to spawn
  ffmpeg (transcode-DoS). A cache miss → 404 (graceful: the card just lacks an image).
  Note: a transcode run that bumps source mtimes invalidates poster-cache keys, so most
  cards are imageless (still link cards) until the feed re-warms each poster.
- **`shareBase` is STORE-GATED.** `config.shareBase` is forced empty without a
  `DATA_DIR`, so a `PUBLIC_SHARE_BASE` set on a store-less instance can't make the
  client advertise minting against a disabled mint route — no store ⇒ direct-URL
  fallback, never a half-enabled mint. `PUBLIC_SHARE_BASE` is per-instance (liked =
  `https://liked-tt.mdbook.me`); only a feed with both a `DATA_DIR` and a base mints.

## 0.8.3 — server-side hide (hidden.json, mirror of starred) + media symlink guard

- **`src/lib/server/hidden.ts` is a faithful mirror of `starred.ts`** (single
  `hidden.json` under `DATA_DIR`, atomic tmp+rename, one serialized write-queue,
  in-memory Set cache, env-gated so it's zero-fs + no-op when `DATA_DIR` is unset,
  never throws). It adds two feed-exclusion exports: `hiddenSetSync()` (synchronous,
  zero-fs in-memory read) and `warmHidden()` (boot populate, fire-and-forget in
  `hooks.server.ts` alongside the scan).
- **The feed exclusion is CONSUMER-side, not in `videos.ts`.** `/api/feed` and
  `+page.server` filter `getFeed()`'s result through `hiddenSetSync()` before
  ordering — so `videos.ts` (serving-four AND `getFeed`) stays byte-identical and the
  cheap-scan path does zero extra filesystem work. A `.size` guard returns the same
  `items` reference when nothing is hidden, keeping the no-hidden response
  byte-identical. Changing `/api/feed` output for hidden items is BY DESIGN (it is
  NOT part of serving-four byte-identity).
- **`loadSet` is compare-and-set — load-bearing (adversarial #4).** `loadSet` does a
  check → `await readFile` → cache-set, and the boot `warmHidden` lane is NOT in the
  `setHidden` write-queue. Without the post-`await` re-check, a hide landing in the
  boot read-window could be clobbered by warm's stale disk snapshot, and the next
  `setHidden` (reading the clobbered cache without re-reading disk) would DURABLY drop
  the name. The fix: `loadSet` never overwrites an already-populated cache for the dir
  (adopts it), and `warmHidden` pre-checks the cache. `starred.ts` shares the same
  check-then-set shape but has no sync feed consumer (smaller blast radius) — apply the
  same guard there if it ever gains one.
- **Three independent "hidden" concerns — don't conflate.** `config.hidden`
  (= `DATA_DIR` set → server-side hide on) vs `allowHide` (`ALLOW_HIDE` → show the
  hide button) vs `ignoreHidden` (`IGNORE_HIDDEN` → skip dotfiles in the scan).
- **The client `persistHidden()` is fire-and-forget with NO rollback** (a failed
  write reappears on reload; rolling back would surprise-unhide) — the same
  best-effort contract as the starred optimistic write. The local-only localStorage
  hide (`stores/hidden.ts` + `applyHidden`) stays as the fallback when the feature is
  off, and the client seeds the set from `GET /api/hidden` on mount (clamping
  `activeIndex` if the seed shrinks the feed).
- **`hidden.json` accumulates names not validated against the feed** (a hide of a
  since-deleted / not-in-feed clip persists; by-design — keeps the toggle off the CIFS
  path). It needs periodic reconciliation against the live manifest, or the seed
  endpoint could intersect with it so dead names self-prune. (adversarial #12, deferred)
- **`/api/media` `lstat`s, never `stat`s — symlink guard (adversarial #1, security).**
  `safeMediaPath` is a purely LEXICAL guard; `stat` FOLLOWS a symlink, so a
  `clip.mp4 -> /etc/passwd` planted in `VIDEO_DIR` (in-dir name, escaping target) would
  have streamed the out-of-dir file with Range support. `statFile` now `lstat`s and
  rejects `isSymbolicLink() || !isFile()` → 404. For a regular file `lstat === stat`, so
  the Range byte math is unchanged (serving-four byte-identical; route-level guard).
  Mirrors the poster route's F7 guard. **`/share/<token>/media` (0.8.4) reuses this byte
  path on an UNAUTH surface — the guard MUST stay; it's a hard 0.8.4 prereq.** The live
  `:ro` library can't be symlink-planted, so `tests/range.test.ts`'s planted-symlink→404
  case is the only regression guard — keep it.

## 0.8.2 — portrait-clip cropping fix (fit from element dims)

- **`applyFit` reads the pooled `<video>`'s own `videoWidth`/`videoHeight` first
  (manifest dims as fallback) and re-fits on `loadedmetadata`.** The 0.7.0 cheap-scan
  feeds carry no intrinsic dims in the manifest, so a manifest-only `pickFit(0, 0, …)`
  hit the unknown-dims guard (`fit.ts:21`) and returned `cover`, top/bottom-cropping a
  portrait clip on a landscape/desktop viewport. At src-swap the element's `videoWidth`
  is still 0, so the fit re-applies once `loadedmetadata` fires (same shape as the
  existing rotation re-fit `$effect`). `fit.ts`/`pickFit` unchanged; the change is
  fit-class-only — zero play-state contact, cure-seven + serving-four byte-identical.
- **Headless can't verify this for H.264 feeds.** Playwright's bundled chromium has no
  H.264 codec, so favorite/liked never fire `loadedmetadata` headlessly (`readyState`
  0, `videoWidth` 0) — the fit-flip is unobservable there. The letterbox lands when
  dims are present (verified on `best`, which has poster-derived dims); favorite/liked
  efficacy needs a real-browser (H.264) eyeball or device check. A `<video>` object-fit
  gate can't be closed by codec-free headless chromium.

## 0.8.1 — play/pause flicker fix (iOS tap-highlight)

- **`-webkit-tap-highlight-color: transparent` on `.tap` is load-bearing — don't
  drop it.** The full-bleed tap target is a `<button>`, so without it iOS Safari
  paints a translucent-black tap-highlight over the _whole card_ on every press: a
  ~7% whole-video dim on each tap (the long-hunted "flicker"). It rides the active
  touch, not the play/pause state, so it fired on every tap and is invisible to a
  JS tap-handler read. Don't re-introduce a default highlight on any full-bleed
  press target.
- **Lesson (capture-first).** Three source-guessed CSS fixes were falsified on
  device before a 60fps capture + per-region luma pinned the real layer. Decider:
  the dim is _uniform_ across the whole video (the far-left strip dims the same as
  the center, ~×0.74 toward `#000`) → a full-bleed overlay, not a glyph-local
  scrim behind the ▶. Demand a device capture / luma trace before a second blind
  CSS guess on a visual bug.

## 0.8.0 — starred favorites + POSTERS/DATA_DIR decoupling + warm-on-boot

- **`POSTERS` is now decoupled from `DATA_DIR` — load-bearing; updates the
  "Posters + metadata gated on `DATA_DIR`" note above.** `DATA_DIR` now means only
  "a writable volume is present" (the prerequisite for any persisted feature).
  Poster/metadata **generation** is gated by a new `POSTERS` env (`config.posters =
dataDir !== '' && parseBool(POSTERS, false)`, default **off**); favorites are
  gated by the volume alone (`config.starred = dataDir !== ''`). The 0.7.0
  cheap-scan moved from `cheap = config.dataDir === ''` to **`cheap =
!config.posters`** — so a feed with a volume (for favorites) but `POSTERS` off
  STAYS readdir-only/~30ms. A naive "add `DATA_DIR` ⇒ full stat" would have
  silently undone 0.7.0 (cold `/api/feed` back to ~24s) and triggered a bulk
  poster encode. **The cheap-scan tripwire is measured on a POSTERS-off feed
  (favorite), not on best (POSTERS=true = full stat by design).**
- **Chokepoint gating + a PROTECTED-FIXTURE forward-rule.** The `POSTERS` gate
  sits ONLY at the chokepoints: `/api/poster` (204 on `!posters` — the worker's
  ONLY trigger ⇒ zero ffmpeg on a posters-off feed), `enrichItems` (identity when
  off ⇒ byte-identical payload), and `worker.enqueueGeneration` (injectable
  `postersEnabled`). The **leaf** generators (`generatePoster`/`generateMeta`/
  `dataCache`) stay volume-gated (`cacheEnabled(dataDir)`) and byte-unchanged —
  reachable only through the now-posters-gated worker. ⚠️ **`tests/gating.test.ts`
  is a protected fixture: any NEW caller of `generatePoster` / `generateMeta` /
  `enqueueGeneration` MUST route through the `POSTERS` gate, or the
  zero-ffmpeg-when-`POSTERS`-off invariant breaks silently.** Don't push the gate
  down into the leaves (it mutates byte-identical generators for an unreachable
  path = a net regression).
- **Favorites (`starred`) — forya's second writable subsystem, mirrors the
  posters discipline.** A single `starred.json` under `DATA_DIR` (`starred.ts`):
  atomic tmp+rename, all writes serialized through one in-process queue (no
  lost-update under concurrent toggles), in-memory `SvelteSet` cache, gated on
  `dataDir !== ''` (no throw / zero fs when disabled). API: `GET /api/starred`
  (`{enabled, starred[]}`), `PUT`/`DELETE /api/starred/<name>` (idempotent,
  `safeMediaPath`-guarded, 404 when disabled). Fully decoupled from the scan
  manifest — a mark never rescans or touches the pooled `<video>` machine. The
  client mirrors it in a `SvelteSet` (optimistic toggle, rolled back on a failed
  write).
- **Double-tap gesture is additive over the cure machine.** `onTapGesture` wraps
  `tapActive()` (called first, synchronous, byte-identical — the in-gesture bless
  is untouched): single-tap = play/pause; a 2nd tap within 300ms on the same card
  = TOGGLE the star + reconcile play/pause to the pre-gesture state (net-no-op via
  the existing `v.pause()`/`tryPlayActive`, no new play path) + a tap-point heart;
  taps 3+ = heart-only (no re-toggle, no play/pause). The cure-seven functions +
  `onTouchStart` are byte-identical to main; serving-four untouched.
  `touch-action: manipulation` on `.tap` kills the iOS double-tap-zoom.
- **Warm-on-boot.** `src/hooks.server.ts` `export const init: ServerInit` fires a
  **fire-and-forget** `void scanVideos(...).catch(()=>{})` at server start —
  NEVER awaited (init IS awaited by SvelteKit before it serves, so awaiting the
  ~24s cold scan would block server-ready). Reuses the 0.7.0 single-flight
  (idempotent vs the first request); build-safe (init doesn't run at `vite
build`). So the first post-restart visitor gets a warm feed.
- **⚠️ Deploy (per-feed, cutover-critical).** Since `DATA_DIR` no longer implies
  posters: feeds that want posters (best, liked) MUST carry `POSTERS=true` in prod
  or they silently lose posters; a favorites-only feed (favorite) sets `DATA_DIR`
  alone → cheap-scan ~30ms + starred.
- **Known: rail black-flicker on tap is PRE-EXISTING (→ 0.8.1).** A brief black
  flash on a play/pause tap reproduces on 0.7.1 prod (`b71fcc1`), so it is NOT a
  0.8.0 regression. Three source-only guesses were all FALSIFIED on device (a
  double-`play()` reconcile, a `.pool-video` GPU-layer pin, and dropping the
  `.rail-btn` `backdrop-filter` — the last proven false by a private-tab test:
  zero `backdrop-filter` in the served CSS, still flashed). Deferred to 0.8.1,
  **capture-first** (iOS screen-record → is the black frame whole-screen or only
  the video rectangle?) — no more blind CSS.

## 0.6.0 / 0.6.1 / 0.6.2 — pooled `<video>` + sound-on carry + first-card two-tap fix + identity-keyed slots (the CURRENT play machine; supersedes the per-card model below)

**What changed.** `Feed.svelte` no longer mounts one `<video>` per card. It owns a
small fixed **pool** of persistent `<video>` elements (`POOL_SIZE = 3` =
prev/cur/next) and reparents + `src`-recycles them across cards as the active
index moves. `VideoCard` is now a presentation **shell** (poster / reveal / seek /
tap) — it holds no `<video>`. Coverage/recycle math is pure + tested in
`src/lib/pool.ts`. **`src/lib/window.ts`/`feedWindow` is removed** — the pool's
fixed prev/cur/next coverage replaces the windowed loader (the active-always-live
idea lives on as the pool window). Decoder count is bounded by the pool (3), fewer
than the old windowed ~6.

**Why.** iOS's "may-play-unmuted" grant is **per-element, durable, and survives
`src` swaps** (harness-proven on iOS 26.5.1). A fresh-`<video>`-per-card design can
never carry sound (every card is a new, unblessed element). Reusing a blessed pool
element via `src`-swap lets **sound carry across scrolls AND across programmatic
auto-advance** after one sound-on tap — the headline 0.6 win.

**Cure-shape invariant (load-bearing — do NOT regress).** The always-muted cure
(0.5.5) is preserved: **no `<video>` ever does an ungestured unmuted `play()`.**
Concretely (0.6.1 model — reverted 0.6.0's start-paused, see the two-tap note
below): every pool element **muted-autoplays continuously** from load (onMount sets
`muted = true`, so the rail shows the muted "tap to unmute" icon; there is no
`loadMute`). The **first tap** (`tapActive`/`toggleMute` → `blessPool`) is a **bare
synchronous `muted = false` flip** on the already-playing pool elements (neighbours
re-muted in the same loop) — iOS grants it because each element is already playing
_in_ the gesture, minting the durable per-element grant for the whole pool. After
that, a becoming-active card is a D-safe off-gesture `muted = false` on an already-
playing blessed element (never a pause→play→unmute). `assertActiveAudio`
(`muted = !(blessed && !muted)`) forces muted pre-bless even on the playing active
card, so audible output is gated entirely on the gesture-minted bless. The `canplay`
self-heal (`shouldRetryOnPlayable`) recovers a cold muted-autoplay; the retry is
always a _muted_ play, so it is cure-safe pre-bless (0.6.0's `blessed` gate was only
needed while pre-bless was start-paused, and was removed in 0.6.1).

**First-card two-tap — FIXED in 0.6.1.** 0.6.0 sometimes needed a second tap to
start the very first (cold/buffered) card with sound. Root cause (**documented
WebKit policy**, not a forya bug): WebKit grants an unmute only on an element whose
playback the gesture is _driving_; a **paused, fully-buffered idle element** —
0.6.0's start-paused active card at tap time — is exactly the case it refuses (a
cold element one-tapped only incidentally, since its `play()` _is_ the load WebKit
blesses; on the LAN `v.load()` + native preload buffer fast, and a prewarm-off A/B
confirmed prewarm was not the cause). The fix (canonical video.js / YouTube / FB
shape) is the **muted-autoplay + in-gesture `muted = false` flip** described in the
cure-shape note above: it **reverts the start-paused model (#472)** back to muted-
autoplaying the active card (still muted → the no-audible-autoplay guarantee holds),
with the bless reduced to a bare synchronous unmute of an already-playing element.
**Verified one-tap on device (iOS 26.5.1).** The `DEBUG_PLAYBACK` overlay's `ua=`
field (`navigator.userActivation.isActive`, captured at the bless flip) reads
gesture-liveness if it ever regresses.

**iOS silent/ringer switch (NOT a bug).** With the hardware silent switch on, iOS
mutes inline `<video>` audio regardless of a valid unmute (`snd=1` in the
`DEBUG_PLAYBACK` overlay yet inaudible). Don't chase a "no sound but bless looks
right" field report as a regression — check the physical switch first.

**First-MB prewarm (kept; not causal for the two-tap).** As a card enters the pool
window, a side-channel `fetch(url, { headers: { Range: 'bytes=0-1048575' } })`
warms its moov + first GOPs into the HTTP cache (faster first paint, esp. on slower
links). Safari reuses the partial for the `<video>`'s own range requests (overlay
`rs` climbs before tap). Superseded prewarms are aborted on a fast flick so they
can't queue ahead of the active card's own load. A `fetch()` is **not** a `play()`,
so the cure-shape is untouched — and it's deduped per-url, never the serving-four.

**0.6.2 — slots keyed by clip IDENTITY, not index.** The pool's three persistent
maps (slot→clip, reveal flags, fresh-arrival tracking) were keyed by **visible
index**; on a hide/undo the `visible` list re-indexes, so a kept element could
strand under a stale index (wrong clip in the cell, stale reveal, a promoted clip
not restarted to `t=0`). They're now keyed by the **stable clip name** —
`slotToName` / `revealedByName` / `lastDrivenName`, mirroring `cardSlotByName` (the
slot-`<div>` map, which was always name-keyed). `coverage()` and `activeIndex` stay
**positional** (the IO drives `activeIndex` off `data-index`); the index→name
translation happens once at the `syncPool` boundary, and `activeSlot()` (active clip
→ its physical slot, by name) replaces every former `slotForCard(activeIndex)`
lookup — **including the cure-critical bless flip in `blessPool`**, where a mis-keyed
slot would unmute the wrong element. `reassignPool` is generic over the key type (the
recycle math is identity-agnostic; the index-keyed tests still hold). Hide is
**active-card-only** (the single global ActionRail button targets `activeItem`;
there's no off-screen-card hide gesture), so the only reachable re-index is hiding
the active card — exactly the case this fixes (device-verified on the ALLOW_HIDE
feeds).

**0.6.2 — foreground re-drive (`onForeground`).** iOS pauses inline `<video>` on
background; on return, `visibilitychange` (visible) + `pageshow` (iOS bfcache) re-
drive the pool via the existing `driveActive()` — **no new play path**. `activeIndex`
is unchanged so `fresh=false` → no `t=0` restart (you keep your spot); audio resumes
on focus (the D-safe off-gesture unmute on the already-playing blessed element — the
muted-only fallback is one branch away if a future iOS revokes the bless on
background, but on-device the grant survived). All drive plays stay muted; cure-shape
intact.

**What the pool supersedes in the sections below.** The per-card cascade guards,
readiness-gated `feedWindow` preload, `VideoCard.onDestroy` decoder release, and the
`shouldGestureUnlock` helper are now **historical**. The iOS _lessons_ they encode
still hold and the pool inherits them (always-muted autoplay, one active card,
decoder discipline, in-gesture recovery — now inline in `Feed.onTouchEnd`), but the
_code_ moved into the pool machine: `shouldGestureUnlock` was deleted (logic inline
in `onTouchEnd`), and the cascade/readiness mechanics now act on the pooled active
element via `tryPlayActive`. Read the sections below for the iOS rationale; read
`Feed.svelte` + `src/lib/pool.ts` for the current implementation.

## iOS autoplay rule (the short version)

A video autoplays on iOS only if it is **`muted`** AND **`playsinline`**, and you
don't fight the browser by decoding many at once. So: both attributes on every
`<video>`, only the active card plays, and `.play()` returns a Promise whose
`.catch()` surfaces a tap-to-play overlay when iOS still refuses.

**Autoplay / first-frame handling** (the deterministic half; iOS-specific tuning
is operator-on-device, criterion 3):

- **Muted autoplay is never gated.** The active card always attempts
  `muted`+`playsinline` autoplay with no tap. On rejection it **retries once on
  the next frame, still muted** (a freshly-mounted/scrolled-to card can
  transiently reject before it's ready). Only if the retry also fails does the
  manual play button show. (0.4 removed the old `playback.unlocked` flag — it had
  no readers once the retry became unconditional.)
- **Autoplay is ALWAYS muted (0.5.5) — the persisted sound pref must NEVER reach a
  fresh autoplay.** `tryPlay` sets `v.muted = true` unconditionally. This was the
  root cause of the long-hunted "every-~8-videos" autoplay break: iOS Safari grants
  gesture-free autoplay ONLY to a muted element, so once the user turned sound on,
  the old `v.muted = muted` made each fresh card do an _unmuted_ `play()` →
  `NotAllowedError` → autoplay revoked document-wide until a gesture (confirmed
  on-device: a muted feed scrolls infinitely clean; the `DEBUG_PLAYBACK` overlay
  pinned the reject as `NotAllowedError`). Sound-on is honoured by unmuting **only
  the active card, inside a user gesture** (`Feed.toggleMute`, and the `touchend`
  handler so sound carries across scrolls) — that's a property set on an
  already-playing element, never a `play()`, so it can't re-trip the gate. The mute
  `$effect` only ever (re)mutes; it never reactively unmutes. **Never set
  `v.muted = false` outside a gesture, and never feed the mute pref into a `play()`
  path.** This is the prevention that superseded chasing it via gesture-unlock
  recovery (the 0.5.3 gesture-unlock stays as a belt-and-suspenders for any residual
  transient reject).
- **Self-heal on playable (0.5.1) — the rAF retry isn't the last word.** The
  `<video>`'s `canplay`/`loadeddata` re-attempt play via the pure
  `shouldRetryOnPlayable` (`src/lib/playback.ts`, guarded by
  `tests/playback.test.ts`): for the active card these fire when the media is
  finally buffered, which is typically AFTER the ~16ms rAF retry already gave up
  on a freshly-scrolled-to card over a slow CIFS origin — so the card plays the
  moment it can instead of sitting dark. `tryPlay` bumps `playGen`, so stale fires
  no-op and a success (`hasPlayed`) short-circuits further retries; the predicate
  requires `active && !paused && !hasPlayed && !errored`, so it never overrides a
  user pause or loops on a hard error. **Plus a complementary race path:** if a
  `play()` rejection happens when the media is ALREADY playable
  (`isMediaReady(el.readyState)` — a lost decoder-handover race, where
  `canplay`/`loadeddata` already fired and won't re-fire), `tryPlay` schedules ONE
  bounded gen-guarded delayed re-attempt (~250ms, not polling). The two paths are
  mutually exclusive by `readyState`: a not-yet-buffered card waits on `canplay`,
  an already-buffered one gets the delayed retry. Together these fixed the two
  pre-existing 0.4.x on-device residuals (fast-scroll-settled card dark; isolated
  rejection on a conformant clip).
- **Gesture-unlock (0.5.3) — the document-wide revocation, a THIRD axis.** On iOS a
  single muted-`play()` rejection (~1/8 cards) revokes autoplay for the **whole
  document**: thereafter every programmatic `play()` rejects, including all of the
  0.5.1 self-heal — the block is **gesture-level, not buffer-level**, so retrying in
  code is futile. The cure is a `play()` call running **synchronously inside a user
  gesture's call stack**, which re-grants permission document-wide ("one tap unlocks
  all"). `Feed` adds two **passive** listeners on the scroll container — `touchend`
  (NOT `pointerup`: a scroll-fling fires `pointercancel` and stops pointer events,
  exactly the failing case) — that call `activeVideo().play()` only when the active
  card is `blocked` AND the touch actually moved (the `activeBlocked && moved` check —
  0.6.0 inlined this into `Feed.onTouchEnd` and removed the old `shouldGestureUnlock`
  pure helper). **0.5.4 fixed a two-tap regression here:** the original
  also keyed a container `click`, so a stationary tap fired the unlock's `play()`
  (via `touchend`) and then the synthesized `click` → `togglePlay` paused it again →
  two taps to recover. The fix gates the unlock on real scroll movement (>10px) and
  drops the `click` arm, so taps go through `togglePlay` alone (one tap) and the
  unlock is purely the scroll-recovery path. `VideoCard` reports its blocked state up
  via a new `onblocked` callback (emitted only while active); `Feed` tracks
  `activeBlocked`, **reset to false on every active-index change** so a stale
  scrolled-past `blocked` can't mis-fire. Active-card-only by design — the in-gesture
  `play()` re-activates the doc and the normal per-card IO autoplay resumes for all
  following cards, so there's NO play-all-visible (which would re-introduce the
  0.2.0 scrolled-past replay). The asymmetry the operator saw — auto-advance never
  fails, manual scroll does — fits this exactly: programmatic auto-advance only fires
  after a clip played to completion (a non-revoked doc by construction), while a slow
  manual drag fires the new card's `play()` mid-drag (finger still down, outside a
  completed gesture) into a possibly-revoked doc. Root cause of the regression: 0.4.0
  deleted the session-scoped `playback.svelte.ts` gesture-unlock store; 0.5.3 is the
  active-`play()` replacement (stronger than the old passive flag, which couldn't
  re-grant iOS permission on its own).
- **Cascade guards (0.4) — a failed autoplay must not break the NEXT card.**
  `VideoCard` has three guards, all in the play path: (1) **generation token**
  `playGen` — every attempt takes `gen = ++playGen`; the rAF retry + both
  `.then/.catch` no-op if `gen !== playGen || !active`. Going inactive and
  `onDestroy` bump `playGen`, so a scrolled-past / unmounted card can't keep
  replaying its decode on top of the next card's startup. `AbortError`
  (pause/load-interrupted play) is treated as benign — never marks `blocked`. (2)
  **decoder release on a real error** — `released = true` drops `src`
  (`src={released ? undefined : item.url}`) to free the iOS decoder so a bad clip
  can't poison the next; a tap (`togglePlay`, with `flushSync` to re-attach `src`
  inside the gesture) or re-activation clears it and retries. **As of 0.5.1 this
  is reserved for a genuine media `error` (or unmount), NOT a transient play()
  rejection** — a rejection now just shows tap-to-play and keeps `src` so the
  `canplay` self-heal above can fire (dropping `src` would have killed its own
  recovery). (3) **`onerror`** handles a `MediaError` (release + `errored` +
  tap-to-play) instead of an eternal spinner; `errored` also stops the self-heal
  from looping on a broken source. Root cause was an
  un-cancelled retry + a never-released failed element + an eager `preload=auto`
  neighbour decoding during the failure — see the readiness gate next.
- **Readiness-gated preload (0.4) — load the current video first.** `feedWindow`
  takes an `activeReady` arg: until the active card reaches `playing`, ONLY it
  fetches (`preload:auto`); every other in-window card stays **mounted but
  `preload:none`**. `Feed` tracks `activeReady` ($state, reset to `false` in the
  IO callback on every active-index change, set `true` by the active card's
  `onready` fired from `onplaying`). Effect: a cold/slow start pulls one stream;
  on scroll the new active card is instantly the sole fetch (about-to-play
  priority); and a failing active never has an eager neighbour decoding alongside
  it (kills the cascade's overlap). The mount window + active-always-live are
  unchanged — only the `preload` HINT is gated. Guarded by `tests/window.test.ts`
  (`activeReady` cases + active-always-live in both states).
- **Spinner and play button are mutually exclusive.** `VideoCard` shows the play
  glyph only when `active && (blocked || paused)` (autoplay refused _or_ the user
  tapped pause) and the buffering spinner only when no play glyph is up — so the
  spinner can never render behind the play button. A normally-autoplaying card
  flashes neither.
- **Reveal-gate, not a nudge (0.3.1).** The `<video>` only becomes visible
  (`opacity: 1`) once it has actually reached `playing` (`hasPlayed`); until then
  the gradient + filename placeholder shows. So a blocked / pre-gesture / still-
  buffering card shows the placeholder, **never a black `<video>`**, and a user-
  paused card (already `hasPlayed`) shows its real painted frame. This replaced
  the 0.3.0 first-frame `currentTime` nudge, which forced a seek that painted a
  black frame under memory pressure (the liked/favorite black-screen) and
  interrupted the active card's pending `play()`. **As of 0.5.3 the placeholder
  cross-fades** rather than hard-cutting: it stays mounted and fades its opacity to
  0 over the same 0.25s the `<video>` fades in (`.placeholder.revealed`,
  `pointer-events:none` so taps still reach the tap target), so the black `.media`
  background never shows through for a frame on reveal. Gated purely on `hasPlayed`,
  so an errored card (never paints) simply keeps the poster up — no stuck-poster
  edge case.

## Future TODOs (not built in v1)

- **Manage-hidden panel** — hiding (0.2.0) only stashes filenames in
  per-device localStorage; there's no way to review or restore hides except
  the transient Undo toast. Planned: an auth-gated panel listing hidden videos
  with restore, likely backed by server-side persistence (which would be the
  first piece of app-owned writable state — keep it out of `VIDEO_DIR`).
- **Multi-feed per instance** — today it's one feed per container
  (`VIDEO_DIR` + `FEED_NAME`); serving several feeds from one instance is a
  future enhancement.
- **In-app native OIDC** — v1 ships no auth; gate at the proxy. Optional in-app
  auth is a TODO.
- **Brand icons** — `static/` ships a minimal gradient-tile "f" mark
  (`apple-touch-icon` + 192/512 PWA icons + favicon); a richer brand mark is polish.
- **Static demo build** — deferred; forya is a server app needing private video
  files, so no GitHub Pages demo (unlike static siblings).

## Acceptance criteria (durable record)

The six observables this project is gated on (also pinned at kickoff; recorded
here so they outlive the chat):

1. **Range** — `curl -sI -r 0-1 .../api/media/<name>` → `206` +
   `Content-Range: bytes 0-1/<size>` + `Content-Length: 2` +
   `Accept-Ranges: bytes`. _(owner: dev · verifier: review)_
2. **Feed** — `curl -s .../api/feed | jq '.items[0]'` has non-null
   `url`/`size`/`type`; dotfiles and `.partial` excluded. _(owner: dev ·
   verifier: review)_
3. **iOS** — real iPhone Safari: autoplay-muted, one-per-screen snap with no
   `100vh` gap, scrub works, add-to-home-screen launches standalone. _(owner:
   dev · verifier: operator, on-device)_
4. **Image** — CI green on `main`; `docker pull registry.mdbook.me/mikayla/forya:latest`
   succeeds. _(owner: dev · verifier: infra)_
5. **Ingress + auth** — public domain → Authentik login → feed; LAN open; both
   TLS; `X-Robots-Tag: noindex` present. _(owner: infra · verifier: review)_
6. **Rollback-ready** — the old feed recoverable from git history;
   `mosswill/erin:latest` still pullable; videos + importer untouched. _(owner:
   infra)_
