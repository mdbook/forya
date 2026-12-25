# Configuration

forya reads its settings from environment variables when it starts. With Compose, put `VIDEOS_PATH`, `FEED_NAME`, `POSTERS` and `BIND_ADDRESS` in a `.env` file next to `compose.yaml`, then run `docker compose up -d --build` again after any change.

## Compose settings

| Variable       | Default     | What it does                                                                               |
| -------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `VIDEOS_PATH`  | required    | Host folder mounted read-only at `/srv/videos`.                                            |
| `FEED_NAME`    | `feed`      | Feed title and home-screen name.                                                           |
| `POSTERS`      | `false`     | Turn on poster and metadata generation.                                                    |
| `BIND_ADDRESS` | `127.0.0.1` | Host address the port is published on. See [access](install.md#access-and-authentication). |

## Server settings

The app reads these directly. Except for `POSTERS`, Compose doesn't pass them through from `.env`, so add them to the `environment` mapping of the service in `compose.yaml`.

| Variable            | Default   | Purpose                                                     |
| ------------------- | --------- | ----------------------------------------------------------- |
| `IGNORE_HIDDEN`     | `true`    | Don't list or serve dotfiles and `*.partial` files.         |
| `ALLOW_HIDE`        | `false`   | Show the hide control; saved across devices with DATA_DIR.  |
| `PRELOAD_AHEAD`     | `3`       | Number of upcoming video cards kept ready.                  |
| `PRELOAD_BEHIND`    | `2`       | Number of previous video cards kept ready.                  |
| `AUTO_ADVANCE`      | `false`   | Start in next-on-end mode instead of looping.               |
| `MAX_COVER_CROP`    | `0.1`     | Maximum fraction cropped before using letterboxing.         |
| `POSTERS`           | `false`   | Generate posters and metadata when `DATA_DIR` is set.       |
| `PUBLIC_SHARE_BASE` | Unset     | External base URL for share links; requires DATA_DIR.       |
| `DEBUG_PLAYBACK`    | `false`   | Show a diagnostic playback overlay.                         |
| `PORT`              | `3000`    | Container listen port; keep aligned with port mapping.      |
| `HOST`              | `0.0.0.0` | Container listen address, not the host's published address. |

Share links that work without your password also need a proxy exemption, see [public share links](install.md#public-share-links).

To run several independent feeds, give each one its own container, video mount,
data volume, feed name and host port.

`DATA_DIR` turns on saved state (favorites, server-side hidden items, share links). Compose sets it to `/data`. Outside Compose it is unset, so those features are off.

If `starred.json`, `hidden.json` or `share.json` in that directory is damaged or unreadable, the feed still loads but changes to that list fail with a 500 and the file is left as it is. Repair the file, or move it away to start that list empty.

## Auto scroll and galleries

The **Autoplay next** control toggles auto scroll. With it off, gallery images
change only through manual navigation (swipes, trackpad gestures or arrow buttons).
With it on, galleries show each non-last image for 3.5 seconds and the last image
for 8 seconds total (not 3.5 + 8) before moving to the next post. Pausing a gallery
holds both timers.
Turning auto scroll off cancels the current dwell; turning it back on starts a
fresh dwell on the current image.

`AUTO_ADVANCE` sets the initial mode; a saved per-feed browser preference takes
precedence.

## Posters

For thumbnails and width/height/duration metadata, set `POSTERS=true` in `.env`
and rerun the start command. ffmpeg and ffprobe are included in the image.
Posters are made lazily, one job at a time at low priority, so the first view of a
clip may not have one yet. Set `POSTERS=false` to turn generation off again;
favorites keep working. Outside Compose, generation requires both `DATA_DIR` and
`POSTERS=true`; neither is enabled by the Dockerfile alone.
