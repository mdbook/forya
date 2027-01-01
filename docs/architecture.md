# How it works

forya is one SvelteKit app (Svelte 5, TypeScript, Node adapter) that serves both the UI and your media from a single non-root container. There is no database.

```
 your video folder (read-only)          browser (phone or desktop)
        |                                      |
        v                                      v
  /srv/videos --> scan --> /api/feed ----> shuffled feed UI
        |                                      |
        +-----> /api/media/<name> <--- Range requests (play, seek)

  /data (optional volume): favorites, hidden items, share links, posters
```

## Media layout

Videos can live directly in `VIDEO_DIR` or its `videos/` subdirectory. Supported
extensions are `.mp4`, `.mov`, `.webm`, and `.m4v`. Files are served as-is, so
browser codec support matters. Arbitrary nested video directories aren't scanned.
Dotfiles and `*.partial` files are ignored by default. The server only hands out the
media types listed here, no symlinked files, and nothing reached through a link that leads
out of `VIDEO_DIR`.

Photo posts use an alphanumeric post ID, such as `abc123.jpg` for a single image
or `abc123_01.jpg`, `abc123_02.jpg` for an ordered gallery. Supported images are
`.jpg`, `.jpeg`, `.png`, `.webp`, and `.gif`. Images with other names, such as
`IMG_1234.jpg`, are skipped. Gallery frames can also live under
`galleries/` or as `galleries/abc123/01.jpg`, `02.jpg`. A numeric-ID gallery can
have a looping soundtrack named `<id>.m4a` or `<id>.mp3` beside its frames.

The page shuffles on each load. It fetches a small first page, then more items
as you scroll. Only nearby videos hold active decoders; recent clips stay warm
for back-scrolling. Galleries use a separate shared audio element so at most one
element is audible. Media that would lose more than `MAX_COVER_CROP` (10%
by default) to cropping is letterboxed instead. That includes ordinary 9:16 clips on most
modern phones.

The media endpoint supports HTTP byte ranges (`206`, `Content-Range`, and
`Accept-Ranges`) so browsers can play and seek without fetching the whole file.
Keyboard controls: Up/Down or `j`/`k` to move, Space to play/pause, `m` to mute.

## Endpoints

| Path                           | Purpose                                                    |
| ------------------------------ | ---------------------------------------------------------- |
| `/`                            | Shuffled feed UI.                                          |
| `/liked`                       | Favorites feed, newest liked first; requires DATA_DIR.     |
| `/api/feed`                    | JSON feed, name-sorted by default.                         |
| `/api/media/<name>`            | GET/HEAD media bytes, with Range support.                  |
| `/api/poster/<name>?v=<mtime>` | Generated JPEG or 204 if unavailable; requires posters.    |
| `/api/starred`                 | GET favorites; PUT/DELETE `/api/starred/<name>` to toggle. |
| `/api/hidden`                  | GET hidden; PUT/DELETE `/api/hidden/<name>` to toggle.     |
| `/api/share`                   | Lists share links; requires DATA_DIR.                      |
| `/api/share/<name>`            | GET creates the share link, DELETE revokes it.             |
| `/share/<token>`               | Public page for one shared clip or gallery.                |
| `/api/healthz`                 | Health check, returns 200 when serving.                    |
| `/manifest.webmanifest`        | Home-screen manifest branded with FEED_NAME.               |

`/api/feed` accepts `?shuffle=1&seed=N` for repeatable shuffling. For pagination use
`?after=<name>&limit=L`, where `<name>` is the last item you have: clips added, removed
or hidden in between cause no repeats or gaps. `?offset=O&limit=L` pages by position
instead. Items have `name`, `url`, and `type`;
`size` and `mtime` may be absent with posters disabled. Gallery items also have
an ordered `media` array and optionally an `audio` object. A cold feed may report
`warming: true` while its initial background scan finishes.

## Background

forya replaced a separate file server and React feed that had trouble with iOS
Safari autoplay, dynamic toolbar sizing, seeking, and too many videos decoding at
once. See [CHANGELOG.md](../CHANGELOG.md) for version history.
