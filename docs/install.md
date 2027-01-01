# Install guide

The [README quick start](../README.md#quick-start) gets you running with Docker Compose. This page covers what comes next: who can reach forya, where it keeps its data, and how to update it.

## Requirements

- Docker with the Compose v2 plugin.
- A folder of `.mp4`, `.mov`, `.webm` or `.m4v` files, plus optional photo galleries (see [architecture](architecture.md#media-layout)).
- A browser that can decode your clips. forya serves files as they are and does not convert anything.

## Access and authentication

forya has **no built-in authentication**. Anyone who can reach it can read your
media and change shared favorites or hidden items. There are no separate user
libraries. Compose binds to `127.0.0.1` by default.

For a trusted LAN, set `BIND_ADDRESS` in `.env` to your computer's LAN IPv4 address
and rerun the start command. Open `http://<that-address>:3000` on your phone.
Anyone on that network can then open the feed without a password.
Browsers only allow link sharing over HTTPS or on `localhost`, so at this address the
share button downloads the clip instead.
Don't forward port 3000 from the internet.

For remote access, keep the loopback binding and put an HTTPS reverse proxy with
authentication in front of **all** routes. For example, with Caddy installed on
the same host, point a domain you own to that host and allow ports 80/443 for TLS.
Generate a password hash with `caddy hash-password`, then replace the domain and
hash placeholder in this Caddyfile snippet:

```caddyfile
feed.example.com {
	basic_auth {
		viewer <paste-password-hash-here>
	}
	reverse_proxy 127.0.0.1:3000
}
```

Reload Caddy after editing. Caddy has to run on the host itself, not in a separate
container, because it proxies to `127.0.0.1`. With this setup share links ask for the
password too; to let anyone open them, see [public share links](#public-share-links).

## Public share links

A share link (`/share/<token>`) opens one clip or gallery without showing the rest of
the feed. The token is random and can't be guessed, but anyone who has the link can
open it until you revoke it.

To make links work for people without your password:

1. Set `PUBLIC_SHARE_BASE` to your external URL (for example `https://feed.example.com`)
   in the Compose service's `environment` and recreate the container. `DATA_DIR` must be
   set too, which Compose does for you. The share button then creates these links.
2. Exempt **only** `/share/*` from the proxy's authentication. That covers everything a
   link needs: the page `/share/<token>`, its bytes `/share/<token>/media` and its preview
   image `/share/<token>/poster` (clips only, needs `POSTERS=true`).

Keep everything else behind the password, above all `/api/*`. `/api/share` is a
different path from `/share`: it lists, creates and revokes links, and `/api/media`
serves the whole library. In Caddy:

```caddyfile
feed.example.com {
	@private not path /share/*
	basic_auth @private {
		viewer <paste-password-hash-here>
	}
	reverse_proxy 127.0.0.1:3000
}
```

Check it from a browser without the password: a share link opens, while `/` and
`/api/share` ask for the login.

### List and revoke links

There is no screen for this yet; use the API. On the machine forya runs on:

```bash
# Every link that currently works, oldest first
curl http://127.0.0.1:3000/api/share

# Revoke the link of one clip (its file name) or gallery (its post ID)
curl -X DELETE http://127.0.0.1:3000/api/share/clip.mp4
```

URL-encode special characters in the name (a space is `%20`). A revoked link returns
404 from then on, though a browser that already played the clip may keep its copy for up
to an hour. Sharing the same clip again creates a new link.

## Data and backups

`VIDEO_DIR` is read-only input. forya never writes, renames, or deletes source
media. The Compose named volume at `/data` inherits the image's non-root ownership
and stores favorites, hidden items, share records, and optional generated caches.
These are shared feed state, not per-user accounts. Back up this volume to keep
them across reinstalls. Stop the container before copying its data for a backup.

To use a host directory instead, replace `forya-data:/data` in `compose.yaml` with
`/path/to/data:/data`. Create the directory first and make it writable by UID/GID
1000:1000 (`chown 1000:1000 /path/to/data` on Linux). A fresh named volume doesn't
need this. Never point `/data` at your source video folder.

## Updating

Download or pull the newer source, then run `docker compose up -d --build` again. Your favorites stay in the `forya-data` volume. `docker compose down` keeps that volume. `docker compose down -v` deletes it.

## Troubleshooting an empty feed

Check `VIDEOS_PATH`, the file extensions, and that UID 1000 can read the folder and its files. Compose refuses to start when `VIDEOS_PATH` is missing, rather than quietly serving an empty library. A clip that shows up but won't play probably uses a codec your browser can't decode. `docker compose logs -f` shows startup output.

forya skips these without logging anything:

- Files in subfolders, except clips in `videos` and photos in `galleries`.
- Symlinks inside the folder, wherever they point.
- Photos whose names don't fit the [media layout](architecture.md#media-layout), such as `IMG_1234.jpg`.
