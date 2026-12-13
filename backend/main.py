from __future__ import annotations

import asyncio
import json
import os
import re
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import yt_dlp
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

YOUTUBE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{11}$")
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}

CACHE_TTL_SECONDS = 7200  # 2 hours
CACHE_MAX_ITEMS = 120
STREAM_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
CACHE_LOCK = asyncio.Lock()

COOKIES_FILE = Path(__file__).with_name("cookies.txt")
DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

app = FastAPI(title="ClearStream PC Streaming Backend", version="1.0.0")

# Strict CORS allowlist (no wildcard + credentials). Override/extend via ALLOWED_ORIGIN env var if needed.
extra_origin = os.getenv("ALLOWED_ORIGIN", "").strip()
origin_regex = (
    r"^https://([a-zA-Z0-9-]+\.)*"
    r"(workers\.dev|pages\.dev|run\.app|web\.app|firebaseapp\.com)$"
    r"|^https://web\.telegram\.org$"
    r"|^http://(localhost|127\.0\.0\.1)(:\d+)?$"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[extra_origin] if extra_origin else [],
    allow_origin_regex=origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["Range", "Content-Type", "X-Pinggy-No-Screen"],
    expose_headers=["Content-Length", "Content-Range", "Accept-Ranges", "Content-Type"],
)


def extract_youtube_id(raw_value: str) -> str:
    value = (raw_value or "").strip()
    if not value:
        raise HTTPException(status_code=400, detail="Пустая ссылка или ID видео")

    if YOUTUBE_ID_RE.match(value):
        return value

    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Некорректная ссылка YouTube")

    host = parsed.hostname.lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise HTTPException(
            status_code=400,
            detail="Разрешены только ссылки на YouTube (youtube.com или youtu.be)",
        )

    video_id: str | None = None
    if host == "youtu.be":
        segment = parsed.path.lstrip("/").split("/")[0]
        video_id = segment
    else:
        qs = parse_qs(parsed.query)
        if "v" in qs and qs["v"]:
            video_id = qs["v"][0]
        else:
            parts = [p for p in parsed.path.split("/") if p]
            if len(parts) >= 2 and parts[0] in {"shorts", "embed", "live", "v"}:
                video_id = parts[1]

    if not video_id or not YOUTUBE_ID_RE.match(video_id):
        raise HTTPException(status_code=400, detail="Не удалось извлечь ID видео YouTube")

    return video_id


def is_allowed_googlevideo_url(raw_url: str) -> bool:
    try:
        parsed = urlparse(raw_url)
    except Exception:
        return False

    if parsed.scheme != "https" or not parsed.hostname:
        return False

    host = parsed.hostname.lower()
    return host.endswith(".googlevideo.com")


def format_views_ru(view_count: Any) -> str:
    try:
        count = int(view_count)
    except (TypeError, ValueError):
        return "YouTube"
    if count >= 1_000_000:
        return f"{count / 1_000_000:.1f} млн просмотров".replace(".0 ", " ")
    if count >= 1_000:
        return f"{round(count / 1_000)} тыс. просмотров"
    return f"{count} просмотров"


def format_upload_date_ru(upload_date: Any) -> str:
    text = str(upload_date or "").strip()
    if len(text) == 8 and text.isdigit():
        return f"{text[6:8]}.{text[4:6]}.{text[0:4]}"
    return "YouTube"


def get_public_base_url(request: Request) -> str:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    forwarded_host = request.headers.get("x-forwarded-host", "").split(",")[0].strip()
    host = forwarded_host or request.headers.get("host") or request.url.netloc
    hostname_only = host.split(":")[0].lower()

    if hostname_only in ("localhost", "127.0.0.1"):
        proto = forwarded_proto or request.url.scheme or "http"
    else:
        proto = "https"

    return f"{proto}://{host}".rstrip("/")


def _base_ydl_opts() -> dict[str, Any]:
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 20,
        "js_runtimes": {"deno": {}, "node": {}},
    }
    if COOKIES_FILE.is_file():
        opts["cookiefile"] = str(COOKIES_FILE)
    return opts


def _extract_stream_sync(video_id: str) -> dict[str, Any]:
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    format_expr = (
        "best[ext=mp4][vcodec^=avc][acodec!=none][height<=1080]/"
        "best[ext=mp4][acodec!=none][vcodec!=none][height<=1080]/"
        "18/"
        "best[ext=mp4][acodec!=none][vcodec!=none]/"
        "best[acodec!=none][vcodec!=none]"
    )

    attempts: list[dict[str, Any]] = [
        {**_base_ydl_opts(), "format": format_expr},
        {
            **_base_ydl_opts(),
            "format": format_expr,
            "extractor_args": {"youtube": {"player_client": ["android_vr", "tv", "ios", "web"]}},
        },
        {
            **_base_ydl_opts(),
            "ignore_no_formats_error": True,
            "extractor_args": {"youtube": {"player_client": ["android_vr", "tv", "ios", "mweb", "web"]}},
        },
    ]

    def _is_progressive_mp4(f: dict[str, Any]) -> bool:
        proto = str(f.get("protocol") or "").lower()
        if "m3u8" in proto or "dash" in proto:
            return False
        url = str(f.get("url") or "")
        if not url or ".m3u8" in url.lower():
            return False
        return (
            f.get("vcodec") not in (None, "none")
            and f.get("acodec") not in (None, "none")
            and is_allowed_googlevideo_url(url)
        )

    info: dict[str, Any] | None = None
    last_error: Exception | None = None
    for opts in attempts:
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                candidate = ydl.extract_info(watch_url, download=False)
            if candidate:
                direct_proto = str(candidate.get("protocol") or "").lower()
                has_direct = (
                    bool(candidate.get("url"))
                    and "m3u8" not in direct_proto
                    and ".m3u8" not in str(candidate.get("url")).lower()
                    and is_allowed_googlevideo_url(str(candidate.get("url")))
                )
                has_prog = any(
                    _is_progressive_mp4(f) for f in (candidate.get("formats") or [])
                )
                if has_direct or has_prog:
                    info = candidate
                    break
        except Exception as exc:
            last_error = exc

    if not info:
        raise RuntimeError(str(last_error or "yt-dlp не смог получить прямой MP4 (установите Deno/Node.js и обновите yt-dlp[default])"))

    formats = info.get("formats") or []
    progressive = [f for f in formats if _is_progressive_mp4(f)]

    if progressive:
        def _fmt_score(f: dict[str, Any]) -> tuple[int, int, int, int]:
            ext_score = 1 if f.get("ext") == "mp4" else 0
            vcodec = str(f.get("vcodec") or "").lower()
            acodec = str(f.get("acodec") or "").lower()
            h264_score = 1 if vcodec.startswith("avc") else 0
            aac_score = 1 if acodec.startswith("mp4a") else 0
            height = int(f.get("height") or 0)
            height_cap = height if height <= 1080 else 0
            return (ext_score, h264_score, aac_score, height_cap)

        chosen = max(progressive, key=_fmt_score)
        upstream_url = str(chosen["url"])
        http_headers = chosen.get("http_headers") or info.get("http_headers") or {}
        mime_type = "video/mp4" if chosen.get("ext") == "mp4" else "video/webm"
        print(
            f"[ClearStream] {video_id} -> format={chosen.get('format_id')} "
            f"ext={chosen.get('ext')} vcodec={chosen.get('vcodec')} acodec={chosen.get('acodec')} "
            f"res={chosen.get('height')}p"
        )
    else:
        upstream_url = str(info.get("url") or "")
        direct_proto = str(info.get("protocol") or "").lower()
        if (
            not upstream_url
            or "m3u8" in direct_proto
            or ".m3u8" in upstream_url.lower()
            or not is_allowed_googlevideo_url(upstream_url)
        ):
            raise RuntimeError("Не найден совместимый прогрессивный MP4-поток (audio+video)")
        http_headers = info.get("http_headers") or {}
        mime_type = "video/mp4" if info.get("ext") in (None, "mp4") else "video/webm"
        print(
            f"[ClearStream] {video_id} -> direct format={info.get('format_id')} "
            f"ext={info.get('ext')} vcodec={info.get('vcodec')} acodec={info.get('acodec')}"
        )

    thumbnails = info.get("thumbnails") or []
    best_thumb = (
        info.get("thumbnail")
        or (thumbnails[-1].get("url") if thumbnails else None)
        or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    )

    return {
        "videoId": video_id,
        "title": str(info.get("title") or "Видео YouTube"),
        "channelId": str(info.get("channel_id") or info.get("uploader_id") or f"UC_{video_id}"),
        "channelName": str(info.get("channel") or info.get("uploader") or "YouTube Канал"),
        "views": format_views_ru(info.get("view_count")),
        "publishedAt": format_upload_date_ru(info.get("upload_date")),
        "duration": int(info.get("duration") or 0),
        "thumbnail": str(best_thumb),
        "upstreamUrl": upstream_url,
        "mimeType": mime_type,
        "userAgent": str(http_headers.get("User-Agent") or DEFAULT_USER_AGENT),
        "cachedAt": time.time(),
    }


async def get_cached_or_resolve_stream(video_id: str, force_refresh: bool = False) -> dict[str, Any]:
    now = time.time()
    if not force_refresh:
        async with CACHE_LOCK:
            cached = STREAM_CACHE.get(video_id)
            if cached and (now - cached["cachedAt"]) < CACHE_TTL_SECONDS:
                STREAM_CACHE.move_to_end(video_id)
                return cached

    try:
        resolved = await run_in_threadpool(_extract_stream_sync, video_id)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Не удалось получить поток видео через yt-dlp: {exc}",
        ) from exc

    async with CACHE_LOCK:
        STREAM_CACHE[video_id] = resolved
        STREAM_CACHE.move_to_end(video_id)
        while len(STREAM_CACHE) > CACHE_MAX_ITEMS:
            STREAM_CACHE.popitem(last=False)

    return resolved


def _search_youtube_sync(query: str, limit: int = 12) -> list[dict[str, Any]]:
    opts = {
        **_base_ydl_opts(),
        "extract_flat": True,
        "skip_download": True,
    }
    search_expr = f"ytsearch{limit}:{query}"
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(search_expr, download=False)

    entries = (info or {}).get("entries") or []
    items: list[dict[str, Any]] = []
    for entry in entries:
        if not entry:
            continue
        vid = str(entry.get("id") or "")
        if not YOUTUBE_ID_RE.match(vid):
            continue
        thumbs = entry.get("thumbnails") or []
        thumb_url = (
            (thumbs[-1].get("url") if thumbs else None)
            or entry.get("thumbnail")
            or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
        )
        items.append(
            {
                "videoId": vid,
                "title": str(entry.get("title") or "Видео YouTube"),
                "channelId": str(entry.get("channel_id") or f"UC_{vid}"),
                "channelName": str(entry.get("channel") or entry.get("uploader") or "YouTube Канал"),
                "views": format_views_ru(entry.get("view_count")),
                "publishedAt": "YouTube",
                "duration": int(entry.get("duration") or 360),
                "thumbnail": str(thumb_url),
            }
        )
    return items


def _parse_duration_text(text: str) -> int:
    parts = [p.strip() for p in (text or "").split(":") if p.strip().isdigit()]
    if len(parts) == 2:
        return int(parts[0]) * 60 + int(parts[1])
    if len(parts) == 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
    return 360


async def _scrape_related_youtube(video_id: str) -> list[dict[str, Any]]:
    url = f"https://www.youtube.com/watch?v={video_id}&hl=ru"
    headers = {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
    }
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        resp = await client.get(url, headers=headers)
        if resp.status_code != 200:
            return []
        html = resp.text

    match = re.search(r"ytInitialData\s*=\s*(\{.+?\});\s*</script>", html)
    if not match:
        return []

    try:
        data = json.loads(match.group(1))
    except json.JSONDecodeError:
        return []

    results: list[dict[str, Any]] = []
    seen: set[str] = {video_id}

    def walk(node: Any) -> None:
        if len(results) >= 12 or node is None:
            return
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return

        renderer = node.get("compactVideoRenderer") or node.get("videoWithContextRenderer")
        if isinstance(renderer, dict):
            vid = str(renderer.get("videoId") or "")
            if YOUTUBE_ID_RE.match(vid) and vid not in seen:
                seen.add(vid)
                title_obj = renderer.get("title") or {}
                title = (
                    title_obj.get("simpleText")
                    or "".join(r.get("text", "") for r in title_obj.get("runs") or [])
                    or "Видео YouTube"
                )
                author_obj = renderer.get("longBylineText") or renderer.get("shortBylineText") or {}
                channel_name = (
                    author_obj.get("simpleText")
                    or "".join(r.get("text", "") for r in author_obj.get("runs") or [])
                    or "YouTube Канал"
                )
                length_obj = renderer.get("lengthText") or {}
                dur_text = length_obj.get("simpleText") or ""
                views_obj = renderer.get("shortViewCountText") or renderer.get("viewCountText") or {}
                views_text = (
                    views_obj.get("simpleText")
                    or "".join(r.get("text", "") for r in views_obj.get("runs") or [])
                    or "YouTube"
                )
                thumbs = (renderer.get("thumbnail") or {}).get("thumbnails") or []
                thumb = (
                    (thumbs[-1].get("url") if thumbs else None)
                    or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                )
                results.append(
                    {
                        "videoId": vid,
                        "title": title,
                        "channelId": f"UC_{vid}",
                        "channelName": channel_name,
                        "views": views_text,
                        "publishedAt": "YouTube",
                        "duration": _parse_duration_text(dur_text),
                        "thumbnail": thumb,
                    }
                )
                return

        for val in node.values():
            walk(val)

    walk(data)
    return results


@app.get("/")
@app.get("/health")
async def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "clearstream-pc-backend",
        "cookies": "detected" if COOKIES_FILE.is_file() else "none",
    }


@app.get("/api/stream")
async def get_stream(
    request: Request,
    url: str = Query(..., min_length=11, max_length=300),
) -> dict[str, Any]:
    video_id = extract_youtube_id(url)
    info = await get_cached_or_resolve_stream(video_id)
    base_url = get_public_base_url(request)

    return {
        "videoId": info["videoId"],
        "title": info["title"],
        "channelId": info["channelId"],
        "channelName": info["channelName"],
        "views": info["views"],
        "publishedAt": info["publishedAt"],
        "duration": info["duration"],
        "thumbnail": info["thumbnail"],
        "streamUrl": f"{base_url}/api/proxy?v={video_id}",
        "isDirectStream": True,
    }


@app.get("/api/proxy")
async def proxy_video_stream(
    request: Request,
    v: str = Query(..., min_length=11, max_length=11),
) -> StreamingResponse:
    video_id = extract_youtube_id(v)
    range_header = request.headers.get("range")

    async def open_upstream(force_refresh: bool = False) -> tuple[httpx.AsyncClient, httpx.Response, dict[str, Any]]:
        info = await get_cached_or_resolve_stream(video_id, force_refresh=force_refresh)
        upstream_url = info["upstreamUrl"]
        if not is_allowed_googlevideo_url(upstream_url):
            raise HTTPException(status_code=502, detail="Недопустимый источник видеопотока")

        req_headers = {"User-Agent": info["userAgent"]}
        if range_header:
            req_headers["Range"] = range_header

        client = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, read=60.0),
            follow_redirects=False,
        )

        target_url = upstream_url
        for _ in range(3):
            req = client.build_request("GET", target_url, headers=req_headers)
            resp = await client.send(req, stream=True)
            if resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("location", "")
                await resp.aclose()
                if not location or not is_allowed_googlevideo_url(location):
                    await client.aclose()
                    raise HTTPException(status_code=502, detail="Отклонено перенаправление видеопотока")
                target_url = location
                continue
            return client, resp, info

        await client.aclose()
        raise HTTPException(status_code=502, detail="Слишком много перенаправлений потока")

    client, upstream_resp, info = await open_upstream(force_refresh=False)

    # Refresh expired signed googlevideo URL once on 403/410
    if upstream_resp.status_code in (403, 410):
        await upstream_resp.aclose()
        await client.aclose()
        client, upstream_resp, info = await open_upstream(force_refresh=True)

    if upstream_resp.status_code >= 400:
        status = upstream_resp.status_code
        await upstream_resp.aclose()
        await client.aclose()
        raise HTTPException(status_code=502, detail=f"Источник потока вернул ошибку {status}")

    pass_headers: dict[str, str] = {
        "Accept-Ranges": upstream_resp.headers.get("accept-ranges", "bytes"),
        "Cache-Control": "no-store",
    }
    for header_name in ("content-length", "content-range"):
        val = upstream_resp.headers.get(header_name)
        if val:
            pass_headers[header_name.title()] = val

    content_type = upstream_resp.headers.get("content-type") or info.get("mimeType") or "video/mp4"

    async def body_iterator():
        try:
            async for chunk in upstream_resp.aiter_bytes(chunk_size=128 * 1024):
                yield chunk
        finally:
            await upstream_resp.aclose()
            await client.aclose()

    return StreamingResponse(
        body_iterator(),
        status_code=upstream_resp.status_code,
        headers=pass_headers,
        media_type=content_type,
    )


@app.get("/api/search")
async def search_videos(q: str = Query(..., min_length=1, max_length=120)) -> dict[str, Any]:
    cleaned = q.strip()
    if not cleaned:
        return {"items": []}
    try:
        items = await run_in_threadpool(_search_youtube_sync, cleaned, 12)
        return {"items": items}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка поиска yt-dlp: {exc}") from exc


@app.get("/api/related")
async def related_videos(
    v: str = Query(..., min_length=11, max_length=11),
    title: str = Query("", max_length=140),
) -> dict[str, Any]:
    video_id = extract_youtube_id(v)
    items = await _scrape_related_youtube(video_id)
    if not items and title.strip():
        try:
            searched = await run_in_threadpool(_search_youtube_sync, title.strip(), 10)
            items = [it for it in searched if it["videoId"] != video_id]
        except Exception:
            items = []
    return {"items": items[:12]}
