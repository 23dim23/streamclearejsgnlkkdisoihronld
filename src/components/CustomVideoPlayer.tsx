import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ExternalLink,
  FastForward,
  ListVideo,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  PlaybackQuality,
  PlaybackSpeed,
  SponsorBlockSettings,
  SponsorCategory,
  SponsorSegment,
  VideoItem,
} from '../types/app';
import { DEMO_VIDEOS } from '../data/mockVideos';
import {
  FALLBACK_OPEN_STREAMS,
  fetchRelatedVideos,
  fetchSponsorSegments,
  fetchVideoStream,
  formatDuration,
  pickFallbackStream,
} from '../services/videoService';
import { API_CONFIG, getCustomBackendUrl } from '../config/api';
import {
  openInExternalBrowser,
  requestTelegramFullscreen,
  triggerHaptic,
} from '../utils/telegram';

interface CustomVideoPlayerProps {
  video: VideoItem | null;
  initialTime?: number;
  isMinimized: boolean;
  sponsorSettings: SponsorBlockSettings;
  isSaved: boolean;
  isSubscribed: boolean;
  onMinimizeChange: (minimized: boolean) => void;
  onClose: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleSubscribe: (video: VideoItem) => void;
  onSkipSegment: (durationSeconds: number) => void;
  onProgressUpdate: (video: VideoItem, currentTime: number, duration: number) => void;
}

interface SkipToastState {
  segment: SponsorSegment;
  label: string;
}

interface YouTubePlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction: () => number;
  setPlaybackRate: (suggestedRate: number) => void;
  mute: () => void;
  unMute: () => void;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YouTubeApiNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YouTubePlayerInstance }) => void;
        onStateChange?: (event: {
          target: YouTubePlayerInstance;
          data: number;
        }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YouTubePlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

interface DocumentPictureInPictureApi {
  window: Window | null;
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
}

declare global {
  interface Window {
    YT?: YouTubeApiNamespace;
    onYouTubeIframeAPIReady?: () => void;
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

let ytApiLoadPromise: Promise<YouTubeApiNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YouTubeApiNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiLoadPromise) {
    return ytApiLoadPromise;
  }

  ytApiLoadPromise = new Promise<YouTubeApiNamespace>((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (existingReady) {
        try {
          existingReady();
        } catch {
          // ignore
        }
      }
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YT Player API unavailable'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiLoadPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (window.YT?.Player) {
        resolve(window.YT);
      }
    }, 1500);
  });

  return ytApiLoadPromise;
}

const SPEED_OPTIONS: PlaybackSpeed[] = [1, 1.25, 1.5, 2];
const QUALITY_OPTIONS: PlaybackQuality[] = ['1080p', '720p', '480p'];

const CATEGORY_META: Record<
  SponsorCategory,
  { label: string; colorClass: string; badgeText: string }
> = {
  sponsor: {
    label: 'Спонсорская вставка',
    colorClass: 'bg-yellow-400',
    badgeText: 'text-yellow-300',
  },
  selfpromo: {
    label: 'Самореклама',
    colorClass: 'bg-purple-500',
    badgeText: 'text-purple-300',
  },
  interaction: {
    label: 'Призыв к действию',
    colorClass: 'bg-cyan-400',
    badgeText: 'text-cyan-300',
  },
  intro: {
    label: 'Заставка',
    colorClass: 'bg-sky-400',
    badgeText: 'text-sky-300',
  },
  outro: {
    label: 'Титры',
    colorClass: 'bg-sky-400',
    badgeText: 'text-sky-300',
  },
};

export function CustomVideoPlayer({
  video,
  initialTime = 0,
  isMinimized,
  sponsorSettings,
  isSaved,
  isSubscribed,
  onMinimizeChange,
  onClose,
  onSelectVideo,
  onToggleSave,
  onToggleSubscribe,
  onSkipSegment,
  onProgressUpdate,
}: CustomVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YouTubePlayerInstance | null>(null);
  const playerShellRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const [playerEngine, setPlayerEngine] = useState<'html5' | 'youtube'>('html5');
  const [hasStartedYt, setHasStartedYt] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [quality, setQuality] = useState<PlaybackQuality>('1080p');
  const [showControls, setShowControls] = useState(true);
  const [openMenu, setOpenMenu] = useState<'speed' | 'quality' | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const isFullscreen = isNativeFullscreen || isPseudoFullscreen;
  const [pipError, setPipError] = useState<string | null>(null);
  const [pipHelperVisible, setPipHelperVisible] = useState(false);
  const pipWindowRef = useRef<Window | null>(null);
  const [activeStreamUrl, setActiveStreamUrl] = useState<string | null>(null);
  const [streamNotice, setStreamNotice] = useState<string | null>(null);
  const hasStreamLoadedRef = useRef<boolean>(false);

  const [segments, setSegments] = useState<SponsorSegment[]>([]);
  const [segmentsSource, setSegmentsSource] = useState<'api' | 'fallback'>('api');
  const [loadingSegments, setLoadingSegments] = useState(false);

  const [relatedVideos, setRelatedVideos] = useState<VideoItem[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [openingRelatedId, setOpeningRelatedId] = useState<string | null>(null);
  const [autoplayNext, setAutoplayNext] = useState(true);
  const [videoEnded, setVideoEnded] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const [skipToast, setSkipToast] = useState<SkipToastState | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<{
    side: 'left' | 'right';
    key: number;
  } | null>(null);

  const ignoredSegmentsRef = useRef<Set<string>>(new Set());
  const countedSegmentsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const lastSavedTickRef = useRef<number>(0);
  const lastSkippedRef = useRef<{ uuid: string; at: number } | null>(null);
  const initialSeekDoneRef = useRef<boolean>(false);
  const fallbackIndexRef = useRef<number>(0);
  const userPausedRef = useRef<boolean>(false);

  const isKnownOpenStream = useCallback((url: string | undefined) => {
    if (!url) return false;
    return FALLBACK_OPEN_STREAMS.some((s) => s.streamUrl === url) ||
      url.includes('media.w3.org/2010/05/') ||
      url.includes('download.blender.org/') ||
      url.includes('vjs.zencdn.net/');
  }, []);

  const normalizeDirectStreamUrl = useCallback(
    (rawUrl: string | undefined, videoId: string, isFallback?: boolean): string | null => {
      if (isFallback || !rawUrl) {
        return null;
      }
      const isDemoVideo = DEMO_VIDEOS.some((d) => d.videoId === videoId);
      if (!isDemoVideo && isKnownOpenStream(rawUrl)) {
        return null;
      }
      if (
        rawUrl.includes('commondatastorage.googleapis.com') ||
        rawUrl.includes('storage.googleapis.com/gtv-videos-bucket')
      ) {
        return isDemoVideo ? pickFallbackStream(videoId).streamUrl : null;
      }
      return rawUrl;
    },
    [isKnownOpenStream]
  );

  const handleHtml5StreamFailure = useCallback(
    (reason: string, mediaError?: { code?: number; message?: string } | null) => {
      if (!video) return;

      const failedUrl = activeStreamUrl;
      const errTag = mediaError?.code
        ? ` [MediaError ${mediaError.code}${mediaError.message ? `: ${mediaError.message}` : ''}]`
        : '';

      // If this is a real searched/linked YouTube video (not an open demo MP4),
      // switch to the YouTube IFrame engine for the EXACT same videoId instead of playing an unrelated clip.
      if (!isKnownOpenStream(failedUrl || undefined)) {
        setPlayerEngine('youtube');
        setActiveStreamUrl(null);
        setHasStartedYt(false);
        setIsBuffering(true);
        setShowControls(true);
        setStreamNotice(
          !API_CONFIG.USE_MOCK_DATA
            ? `Не удалось получить прямой MP4-поток от сервера${errTag} — включён резервный YouTube-плеер.`
            : `Прямой поток YouTube недоступен без сервера${errTag} — включён YouTube-плеер со SponsorBlock.`
        );

        // Probe failed stream URL briefly to surface exact cause (e.g., 502 yt-dlp error, HTML interstitial, or codec)
        if (failedUrl && !API_CONFIG.USE_MOCK_DATA) {
          if (failedUrl.includes('pinggy') && failedUrl.startsWith('https://')) {
            setStreamNotice(
              'Бесплатный туннель Pinggy блокирует прямой тег <video> в окне предпросмотра (нужен туннель без заглушки, например cloudflared с DNS 1.1.1.1, либо тест на домене Cloudflare).'
            );
            return;
          }

          fetch(failedUrl, { headers: { Range: 'bytes=0-1' } })
            .then(async (res) => {
              const ct = res.headers.get('content-type') || '';
              if (!res.ok) {
                let detail = `HTTP ${res.status}`;
                try {
                  const json = (await res.json()) as { detail?: string };
                  if (json.detail) detail = json.detail;
                } catch {
                  // ignore non-json
                }
                setStreamNotice(
                  `Сервер потоков вернул ошибку (${detail})${errTag} — включён резервный YouTube-плеер.`
                );
              } else if (ct.includes('text/html')) {
                setStreamNotice(
                  'Туннель вернул HTML-страницу вместо MP4 — проверьте обход заглушки туннеля или откройте сайт на Cloudflare.'
                );
              } else {
                setStreamNotice(
                  `Поток ответил (${res.status}, ${ct || 'unknown'})${errTag}, но браузер не смог его воспроизвести — включён YouTube-плеер.`
                );
              }
            })
            .catch(() => {
              setStreamNotice(
                `Сервер потоков не отвечает${errTag} — проверьте ПК и туннель в Настройках.`
              );
            });
        }
        return;
      }

      const candidates = FALLBACK_OPEN_STREAMS.map((s) => s.streamUrl).filter(
        (u) => u !== activeStreamUrl
      );
      if (fallbackIndexRef.current < candidates.length) {
        const nextUrl = candidates[fallbackIndexRef.current];
        fallbackIndexRef.current += 1;
        setActiveStreamUrl(nextUrl);
        setStreamNotice(reason);
      } else {
        setPlayerEngine('youtube');
        setActiveStreamUrl(null);
        setStreamNotice(null);
      }
      setIsBuffering(false);
      setIsPlaying(false);
      setShowControls(true);
    },
    [video, activeStreamUrl, isKnownOpenStream]
  );

  // Fetch SponsorBlock segments and initialize stream/engine whenever video changes
  useEffect(() => {
    if (!video) return;

    let cancelled = false;
    ignoredSegmentsRef.current = new Set();
    countedSegmentsRef.current = new Set();
    initialSeekDoneRef.current = false;
    hasStreamLoadedRef.current = false;
    fallbackIndexRef.current = 0;
    userPausedRef.current = false;
    setSkipToast(null);
    setOpenMenu(null);
    setPipError(null);
    setPipHelperVisible(false);
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.close();
      } catch {
        // ignore
      }
      pipWindowRef.current = null;
    }
    setStreamNotice(null);
    setIsPseudoFullscreen(false);
    setHasStartedYt(false);
    setIsPlaying(false);
    setVideoEnded(false);
    setNextCountdown(null);
    setOpeningRelatedId(null);
    setCurrentTime(initialTime || 0);
    setDuration(video.duration || 0);
    setLoadingSegments(true);
    setLoadingRelated(true);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    const directUrl = normalizeDirectStreamUrl(
      video.streamUrl,
      video.videoId,
      video.isFallbackStream
    );

    const activeBackendBase = API_CONFIG.ACTIVE_BACKEND_URL.replace(/\/$/, '');
    const isFromActiveBackend =
      Boolean(activeBackendBase) &&
      Boolean(directUrl) &&
      (directUrl!.startsWith(activeBackendBase) ||
        directUrl!.startsWith('/__tunnel_proxy__') ||
        directUrl!.startsWith('/api/tunnel-proxy'));

    let resolvedDirectUrl = directUrl;

    if (activeBackendBase && !isFromActiveBackend) {
      // Video came from History, Watch Later, Subscriptions, or an older tunnel URL — refresh from active yt-dlp backend
      setIsBuffering(true);
      setActiveStreamUrl(null);
      fetchVideoStream(video.videoId, video)
        .then((resolved) => {
          if (cancelled) return;
          if (resolved.streamUrl) {
            resolvedDirectUrl = resolved.streamUrl;
            setPlayerEngine('html5');
            setActiveStreamUrl(resolved.streamUrl);
            setIsBuffering(true);
            setStreamNotice(null);
          } else {
            setPlayerEngine('youtube');
            setActiveStreamUrl(null);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setPlayerEngine('youtube');
          setActiveStreamUrl(null);
          setIsBuffering(false);
          setStreamNotice(
            err instanceof Error
              ? `${err.message} — включён резервный YouTube-плеер.`
              : 'Сервер yt-dlp не ответил — включён резервный YouTube-плеер.'
          );
        });
    } else if (directUrl) {
      setPlayerEngine('html5');
      setActiveStreamUrl(directUrl);
      setIsBuffering(true);
    } else {
      setPlayerEngine('youtube');
      setActiveStreamUrl(null);
      setIsBuffering(true);
      setStreamNotice(
        !activeBackendBase
          ? 'Сервер yt-dlp не подключён в Настройках — ролик открыт через YouTube-плеер (предустановленные видео идут с открытого MP4 CDN).'
          : null
      );
    }

    const isDemoVideo = DEMO_VIDEOS.some((d) => d.videoId === video.videoId);
    fetchSponsorSegments(video.videoId, video.duration, isDemoVideo).then((res) => {
      if (cancelled) return;
      setSegments(res.segments);
      setSegmentsSource(res.source);
      setLoadingSegments(false);
    });

    fetchRelatedVideos(video).then((items) => {
      if (cancelled) return;
      setRelatedVideos(items);
      setLoadingRelated(false);
    });

    // Watchdog: if HTML5 direct proxy stream stalls > 12s, switch to YouTube engine for the exact videoId
    const watchdog = window.setTimeout(() => {
      if (!cancelled && !hasStreamLoadedRef.current && resolvedDirectUrl) {
        if (!isKnownOpenStream(resolvedDirectUrl)) {
          setPlayerEngine('youtube');
          setActiveStreamUrl(null);
          setStreamNotice(
            !API_CONFIG.USE_MOCK_DATA
              ? 'Сервер потоков не отдал видео за 12 сек — включён резервный YouTube-плеер (в нём на телефоне недоступны PiP и фон).'
              : 'Прямой поток YouTube не ответил вовремя — запущен плеер для выбранного ролика со SponsorBlock.'
          );
        }
        setIsBuffering(false);
        setShowControls(true);
      }
    }, 12000);

    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
    };
  }, [
    video?.videoId,
    video?.streamUrl,
    video?.isFallbackStream,
    normalizeDirectStreamUrl,
    isKnownOpenStream,
  ]);

  // Listen to native fullscreen changes (standard + WebKit)
  useEffect(() => {
    const handleFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsNativeFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  // Keep HTML5 audio/video alive when tab is backgrounded unless user manually paused
  useEffect(() => {
    if (!video || playerEngine !== 'html5') return;
    const handleVisibilityChange = () => {
      const el = videoRef.current;
      if (!el || userPausedRef.current || el.ended || isMuted) return;
      if (document.visibilityState === 'hidden' && !document.pictureInPictureElement) {
        window.setTimeout(() => {
          const currentEl = videoRef.current;
          if (
            currentEl &&
            document.visibilityState === 'hidden' &&
            !userPausedRef.current &&
            currentEl.paused &&
            !currentEl.ended
          ) {
            currentEl.play().catch(() => {});
          }
        }, 160);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [video, playerEngine, isMuted]);

  // Auto-hide controls while playing
  const scheduleControlsHide = useCallback(() => {
    if (controlsTimerRef.current) {
      window.clearTimeout(controlsTimerRef.current);
    }
    if (isPlaying && !openMenu) {
      controlsTimerRef.current = window.setTimeout(() => {
        setShowControls(false);
      }, 2800);
    }
  }, [isPlaying, openMenu]);

  useEffect(() => {
    scheduleControlsHide();
    return () => {
      if (controlsTimerRef.current) {
        window.clearTimeout(controlsTimerRef.current);
      }
    };
  }, [scheduleControlsHide, showControls]);

  const isCategoryEnabled = useCallback(
    (category: SponsorCategory): boolean => {
      switch (category) {
        case 'sponsor':
          return sponsorSettings.sponsor;
        case 'selfpromo':
          return sponsorSettings.selfpromo;
        case 'interaction':
          return sponsorSettings.interaction;
        case 'intro':
        case 'outro':
          return sponsorSettings.introOutro;
        default:
          return false;
      }
    },
    [sponsorSettings]
  );

  const showSkipNotification = useCallback((segment: SponsorSegment) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    const label =
      segment.category === 'sponsor'
        ? 'Рекламная интеграция пропущена'
        : `${CATEGORY_META[segment.category].label} пропущена`;

    setSkipToast({ segment, label });
    toastTimerRef.current = window.setTimeout(() => {
      setSkipToast(null);
    }, 3500);
  }, []);

  const seekUnified = useCallback(
    (targetTime: number) => {
      if (playerEngine === 'youtube') {
        const yt = ytPlayerRef.current;
        if (!yt) return;
        const maxDur = yt.getDuration?.() || duration || 0;
        const clamped = maxDur > 0 ? Math.max(0, Math.min(maxDur, targetTime)) : Math.max(0, targetTime);
        yt.seekTo(clamped, true);
        setCurrentTime(clamped);
        return;
      }
      const el = videoRef.current;
      if (!el) return;
      const maxDur = el.duration || duration || 0;
      const clamped = maxDur > 0 ? Math.max(0, Math.min(maxDur, targetTime)) : Math.max(0, targetTime);
      el.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [playerEngine, duration]
  );

  const processPlaybackTick = useCallback(
    (nowTime: number, totalDur: number) => {
      if (!video) return;

      // Save watch progress every 2 seconds
      if (Math.abs(nowTime - lastSavedTickRef.current) >= 2) {
        lastSavedTickRef.current = nowTime;
        onProgressUpdate(video, nowTime, totalDur);
      }

      // SponsorBlock auto-skip check
      const nowMs = Date.now();
      for (const seg of segments) {
        if (!isCategoryEnabled(seg.category)) continue;
        if (ignoredSegmentsRef.current.has(seg.uuid)) continue;
        if (
          lastSkippedRef.current &&
          lastSkippedRef.current.uuid === seg.uuid &&
          nowMs - lastSkippedRef.current.at < 1500
        ) {
          continue;
        }

        if (nowTime >= Math.max(0, seg.start - 0.15) && nowTime < seg.end - 0.15) {
          lastSkippedRef.current = { uuid: seg.uuid, at: nowMs };
          seekUnified(seg.end);
          triggerHaptic('light');
          showSkipNotification(seg);

          if (!countedSegmentsRef.current.has(seg.uuid)) {
            countedSegmentsRef.current.add(seg.uuid);
            onSkipSegment(seg.end - seg.start);
          }
          break;
        }
      }
    },
    [
      video,
      segments,
      isCategoryEnabled,
      seekUnified,
      showSkipNotification,
      onProgressUpdate,
      onSkipSegment,
    ]
  );

  // Keep latest tick handler in a ref so the YT polling interval always sees fresh SponsorBlock segments & settings
  const processTickRef = useRef(processPlaybackTick);
  useEffect(() => {
    processTickRef.current = processPlaybackTick;
  }, [processPlaybackTick]);

  // Mount & poll YouTube IFrame Player API when playerEngine === 'youtube'
  useEffect(() => {
    if (!video || playerEngine !== 'youtube') {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      if (ytContainerRef.current) {
        ytContainerRef.current.innerHTML = '';
      }
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    const container = ytContainerRef.current;
    if (!container) return;

    container.innerHTML = '';
    const mountNode = document.createElement('div');
    mountNode.className = 'h-full w-full';
    container.appendChild(mountNode);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !container.isConnected) return;

        const player = new YT.Player(mountNode, {
          width: '100%',
          height: '100%',
          videoId: video.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            origin: window.location.origin,
            start: initialTime > 3 ? Math.floor(initialTime) : 0,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              hasStreamLoadedRef.current = true;
              setIsBuffering(false);
              const ytDur = event.target.getDuration?.();
              if (ytDur && Number.isFinite(ytDur) && ytDur > 0) {
                setDuration(ytDur);
              }
              if (isMuted) {
                event.target.mute();
              } else {
                event.target.unMute();
              }
              try {
                event.target.setPlaybackRate(playbackSpeed);
              } catch {
                // ignore
              }
              try {
                event.target.playVideo();
              } catch {
                // Mobile WebView may require user tap on iframe
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              const PLAYING = YT.PlayerState?.PLAYING ?? 1;
              const PAUSED = YT.PlayerState?.PAUSED ?? 2;
              const BUFFERING = YT.PlayerState?.BUFFERING ?? 3;
              const ENDED = YT.PlayerState?.ENDED ?? 0;
              const CUED = YT.PlayerState?.CUED ?? 5;

              if (state === PLAYING) {
                hasStreamLoadedRef.current = true;
                setHasStartedYt(true);
                setIsPlaying(true);
                setIsBuffering(false);
                setVideoEnded(false);
                setNextCountdown(null);
                const ytDur = event.target.getDuration?.();
                if (ytDur && Number.isFinite(ytDur) && ytDur > 0) {
                  setDuration(ytDur);
                }
              } else if (state === PAUSED) {
                setIsPlaying(false);
                setIsBuffering(false);
                const t = event.target.getCurrentTime?.() || 0;
                const d = event.target.getDuration?.() || video.duration || 0;
                onProgressUpdate(video, t, d);
              } else if (state === BUFFERING) {
                setIsBuffering(true);
              } else if (state === ENDED) {
                setIsPlaying(false);
                setIsBuffering(false);
                handleVideoEndedRef.current();
              } else if (state === CUED) {
                setIsPlaying(false);
                setIsBuffering(false);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              hasStreamLoadedRef.current = true;
              setIsBuffering(false);
              setIsPlaying(false);
              setShowControls(true);
              setStreamNotice(
                `Владелец видео ограничил встроенное воспроизведение (код ${event.data}). Вы можете открыть его напрямую на YouTube.`
              );
            },
          },
        });

        ytPlayerRef.current = player;

        pollTimer = window.setInterval(() => {
          if (cancelled || !ytPlayerRef.current) return;
          try {
            const state = ytPlayerRef.current.getPlayerState?.();
            const nowTime = ytPlayerRef.current.getCurrentTime?.() || 0;
            const totalDur = ytPlayerRef.current.getDuration?.() || video.duration || 0;
            const loadedFrac = ytPlayerRef.current.getVideoLoadedFraction?.() || 0;
            if (totalDur > 0) {
              setDuration(totalDur);
              setBufferedEnd(loadedFrac * totalDur);
            }
            if (state === 1) {
              setCurrentTime(nowTime);
              processTickRef.current(nowTime, totalDur);
            }
          } catch {
            // ignore transient bridge errors
          }
        }, 250);
      })
      .catch(() => {
        if (cancelled) return;
        setIsBuffering(false);
        setShowControls(true);
        setStreamNotice(
          'Не удалось загрузить плеер YouTube. Проверьте соединение с интернетом.'
        );
      });

    return () => {
      cancelled = true;
      if (pollTimer) {
        window.clearInterval(pollTimer);
      }
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [video?.videoId, playerEngine]);

  // Sync mute state to YT.Player when toggled
  useEffect(() => {
    if (playerEngine !== 'youtube' || !ytPlayerRef.current) return;
    try {
      if (isMuted) {
        ytPlayerRef.current.mute();
      } else {
        ytPlayerRef.current.unMute();
      }
    } catch {
      // ignore
    }
  }, [isMuted, playerEngine]);

  const handleUndoSkip = () => {
    if (!skipToast) return;
    const { segment } = skipToast;
    ignoredSegmentsRef.current.add(segment.uuid);
    seekUnified(segment.start);
    setSkipToast(null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    triggerHaptic('light');
  };

  const togglePlay = useCallback(() => {
    if (playerEngine === 'youtube') {
      const yt = ytPlayerRef.current;
      if (!yt) return;
      if (isPlaying) {
        yt.pauseVideo();
      } else {
        yt.playVideo();
      }
      setShowControls(true);
      triggerHaptic('light');
      return;
    }

    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      userPausedRef.current = false;
      el.play().catch(() => {
        // Autoplay may be blocked until user interaction
      });
    } else {
      userPausedRef.current = true;
      el.pause();
    }
    setShowControls(true);
    triggerHaptic('light');
  }, [playerEngine, isPlaying]);

  const seekBy = useCallback(
    (delta: number) => {
      if (playerEngine === 'youtube') {
        const yt = ytPlayerRef.current;
        if (!yt) return;
        const maxDur = yt.getDuration?.() || duration || 0;
        const cur = yt.getCurrentTime?.() || currentTime;
        const target = maxDur > 0 ? Math.max(0, Math.min(maxDur, cur + delta)) : Math.max(0, cur + delta);
        yt.seekTo(target, true);
        setCurrentTime(target);
        triggerHaptic('light');
        return;
      }
      const el = videoRef.current;
      if (!el) return;
      const maxDur = el.duration || duration || 0;
      const target = Math.max(0, Math.min(maxDur, el.currentTime + delta));
      el.currentTime = target;
      setCurrentTime(target);
      triggerHaptic('light');
    },
    [playerEngine, duration, currentTime]
  );

  const handleZoneTap = (
    side: 'left' | 'right',
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    const now = Date.now();
    const last = lastTapRef.current;

    if (last && last.side === side && now - last.time < 260) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = null;
      seekBy(side === 'left' ? -10 : 10);
      setSeekFeedback({ side, key: now });
      window.setTimeout(() => {
        setSeekFeedback((prev) => (prev?.key === now ? null : prev));
      }, 650);
    } else {
      lastTapRef.current = { time: now, side };
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
      }
      tapTimerRef.current = window.setTimeout(() => {
        setOpenMenu(null);
        setShowControls((prev) => !prev);
        lastTapRef.current = null;
      }, 240);
    }
  };

  const handleSpeedSelect = (speed: PlaybackSpeed) => {
    setPlaybackSpeed(speed);
    if (playerEngine === 'youtube') {
      try {
        ytPlayerRef.current?.setPlaybackRate(speed);
      } catch {
        // ignore
      }
    } else if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    setOpenMenu(null);
    triggerHaptic('light');
  };

  const handleQualitySelect = (nextQuality: PlaybackQuality) => {
    setQuality(nextQuality);
    setOpenMenu(null);
    triggerHaptic('light');

    if (playerEngine === 'html5') {
      const el = videoRef.current;
      if (el) {
        const resumeAt = el.currentTime;
        const wasPlaying = !el.paused;
        el.currentTime = resumeAt;
        if (wasPlaying) {
          el.play().catch(() => {});
        }
      }
    }
  };

  const handlePictureInPicture = async () => {
    if (!video) return;
    setPipError(null);
    setPipHelperVisible(false);

    // 1. Toggle Document Picture-in-Picture if already open
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.close();
      } catch {
        // ignore
      }
      pipWindowRef.current = null;
      triggerHaptic('light');
      return;
    }

    // 2. YouTube IFrame Engine: use Document Picture-in-Picture API when available (Chrome/Edge/Chromium)
    if (playerEngine === 'youtube') {
      const docPip = window.documentPictureInPicture;
      if (docPip && typeof docPip.requestWindow === 'function') {
        try {
          const pipWin = await docPip.requestWindow({ width: 384, height: 216 });
          pipWindowRef.current = pipWin;
          pipWin.document.body.style.margin = '0';
          pipWin.document.body.style.background = '#000';
          pipWin.document.body.style.overflow = 'hidden';

          const iframe = pipWin.document.createElement('iframe');
          const startSec = Math.max(0, Math.floor(ytPlayerRef.current?.getCurrentTime?.() || currentTime));
          iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(
            video.videoId
          )}?autoplay=1&start=${startSec}&playsinline=1&rel=0&modestbranding=1`;
          iframe.style.width = '100%';
          iframe.style.height = '100%';
          iframe.style.border = '0';
          iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
          iframe.allowFullscreen = true;
          pipWin.document.body.appendChild(iframe);

          try {
            ytPlayerRef.current?.pauseVideo();
          } catch {
            // ignore
          }

          pipWin.addEventListener('pagehide', () => {
            pipWindowRef.current = null;
          });
          triggerHaptic('light');
          return;
        } catch {
          // Fall through to mobile helper
        }
      }

      // Mobile browsers (iOS Safari / Android Chrome / Telegram WebView) block JS PiP on cross-origin iframes.
      // Show friendly 1-tap actions instead of a technical error.
      setIsPseudoFullscreen(false);
      requestTelegramFullscreen(false);
      setPipHelperVisible(true);
      triggerHaptic('light');
      return;
    }

    // 3. Direct HTML5 MP4 Engine: keep synchronous user gesture intact for mobile browsers
    const el = videoRef.current as (HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
      webkitPresentationMode?: string;
    }) | null;
    if (!el) return;

    if (el.paused) {
      userPausedRef.current = false;
      void el.play().catch(() => {});
    }

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        triggerHaptic('light');
        return;
      }

      if (
        typeof el.webkitSupportsPresentationMode === 'function' &&
        el.webkitSupportsPresentationMode('picture-in-picture') &&
        typeof el.webkitSetPresentationMode === 'function'
      ) {
        el.webkitSetPresentationMode(
          el.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'
        );
        triggerHaptic('light');
        return;
      }

      if (
        document.pictureInPictureEnabled &&
        'requestPictureInPicture' in el &&
        typeof el.requestPictureInPicture === 'function'
      ) {
        await el.requestPictureInPicture();
        triggerHaptic('light');
        return;
      }
    } catch {
      // Fall through to mobile helper
    }

    setIsPseudoFullscreen(false);
    requestTelegramFullscreen(false);
    setPipHelperVisible(true);
    triggerHaptic('light');
  };

  const handleFullscreen = async () => {
    const container = playerShellRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const el = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
    }) | null;
    if (!container) return;

    if (isFullscreen) {
      setIsPseudoFullscreen(false);
      requestTelegramFullscreen(false);
      try {
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (el?.webkitExitFullscreen) {
          el.webkitExitFullscreen();
        }
        (screen.orientation as { unlock?: () => void } | undefined)?.unlock?.();
      } catch {
        // ignore
      }
      triggerHaptic('light');
      return;
    }

    // 1. Expand Telegram Mini App into native fullscreen if supported (Bot API 8.0+)
    requestTelegramFullscreen(true);

    // 2. Try standard / WebKit container fullscreen (desktop & Android Chrome)
    let enteredNative = false;
    try {
      if (container.requestFullscreen) {
        await container.requestFullscreen();
        enteredNative = Boolean(document.fullscreenElement);
      } else if (container.webkitRequestFullscreen) {
        await container.webkitRequestFullscreen();
        enteredNative = true;
      }
    } catch {
      enteredNative = false;
    }

    // 3. Universal mobile fallback (iOS Safari & Telegram WebView): expand player to 100% viewport with SponsorBlock overlay
    if (!enteredNative) {
      setIsPseudoFullscreen(true);
    }

    // 4. Attempt landscape lock where supported
    try {
      const orientation = screen.orientation as {
        lock?: (mode: string) => Promise<void>;
      } | undefined;
      await orientation?.lock?.('landscape');
    } catch {
      // ignore if orientation lock is disallowed
    }

    triggerHaptic('light');
  };

  const seekFromClientX = (clientX: number) => {
    const bar = timelineRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const total =
      playerEngine === 'youtube'
        ? ytPlayerRef.current?.getDuration?.() || duration || 1
        : videoRef.current?.duration || duration || 1;
    const nextTime = ratio * total;
    seekUnified(nextTime);
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el || !video) return;

    const nowTime = el.currentTime;
    const totalDur = el.duration || video.duration || 0;
    setCurrentTime(nowTime);
    if (totalDur > 0) setDuration(totalDur);

    if (el.buffered.length > 0) {
      setBufferedEnd(el.buffered.end(el.buffered.length - 1));
    }

    processPlaybackTick(nowTime, totalDur);
  };

  const handleLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el || !video) return;
    hasStreamLoadedRef.current = true;
    if (el.duration && Number.isFinite(el.duration)) {
      setDuration(el.duration);
    }
    el.playbackRate = playbackSpeed;
    if (!initialSeekDoneRef.current && initialTime > 0 && initialTime < el.duration - 2) {
      el.currentTime = initialTime;
      setCurrentTime(initialTime);
      initialSeekDoneRef.current = true;
    }
    setIsBuffering(false);
    userPausedRef.current = false;
    el.play().catch(() => {
      setIsPlaying(false);
      setIsBuffering(false);
      setShowControls(true);
    });
  };

  const handleClose = () => {
    userPausedRef.current = true;
    if (video) {
      if (playerEngine === 'youtube') {
        const yt = ytPlayerRef.current;
        if (yt) {
          onProgressUpdate(video, yt.getCurrentTime?.() || currentTime, yt.getDuration?.() || video.duration);
          try {
            yt.pauseVideo();
          } catch {
            // ignore
          }
        }
      } else if (videoRef.current) {
        onProgressUpdate(
          video,
          videoRef.current.currentTime,
          videoRef.current.duration || video.duration
        );
        videoRef.current.pause();
      }
    }
    setIsPseudoFullscreen(false);
    requestTelegramFullscreen(false);
    onClose();
  };

  // Register OS Media Session metadata & action handlers (only when video or engine changes)
  useEffect(() => {
    if (!video || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    try {
      if ('MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: video.title,
          artist: video.channelName,
          album: 'ClearStream',
          artwork: video.thumbnail
            ? [{ src: video.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
            : [],
        });
      }
      navigator.mediaSession.setActionHandler('play', () => {
        userPausedRef.current = false;
        if (playerEngine === 'youtube') {
          ytPlayerRef.current?.playVideo();
        } else {
          videoRef.current?.play().catch(() => {});
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        userPausedRef.current = true;
        if (playerEngine === 'youtube') {
          ytPlayerRef.current?.pauseVideo();
        } else {
          videoRef.current?.pause();
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        seekBy(-(details.seekOffset || 10));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        seekBy(details.seekOffset || 10);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekUnified(details.seekTime);
        }
      });
    } catch {
      // Ignore unsupported MediaSession handlers
    }
  }, [video?.videoId, video?.title, video?.channelName, video?.thumbnail, playerEngine, seekBy, seekUnified]);

  // Keep MediaSession playbackState in sync without recreating metadata
  useEffect(() => {
    if (!video || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore
    }
  }, [video, isPlaying]);

  const handlePlayRelated = useCallback(
    async (item: VideoItem) => {
      setNextCountdown(null);
      setVideoEnded(false);
      setOpeningRelatedId(item.videoId);
      triggerHaptic('light');
      try {
        if (item.streamUrl) {
          onSelectVideo(item);
        } else {
          const resolved = await fetchVideoStream(item.videoId, item);
          onSelectVideo(resolved);
        }
      } catch {
        onSelectVideo({ ...item, streamUrl: '', isFallbackStream: true });
      } finally {
        setOpeningRelatedId(null);
      }
    },
    [onSelectVideo]
  );

  const handleVideoEnded = useCallback(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setVideoEnded(true);
    setShowControls(true);
    if (autoplayNext && relatedVideos.length > 0 && !isMinimized) {
      setNextCountdown(5);
    }
  }, [autoplayNext, relatedVideos.length, isMinimized]);

  const handleVideoEndedRef = useRef(handleVideoEnded);
  useEffect(() => {
    handleVideoEndedRef.current = handleVideoEnded;
  }, [handleVideoEnded]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      const nextItem = relatedVideos[0];
      setNextCountdown(null);
      if (nextItem) {
        handlePlayRelated(nextItem);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, relatedVideos, handlePlayRelated]);

  if (!video) return null;

  const effectiveDuration = duration || video.duration || 1;
  const progressPercent = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));
  const bufferedPercent = Math.min(100, Math.max(0, (bufferedEnd / effectiveDuration) * 100));
  const allowFirstIframeTap = playerEngine === 'youtube' && !hasStartedYt && !isPlaying;
  const customBackend = getCustomBackendUrl();
  const externalBrowserUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?v=${encodeURIComponent(video.videoId)}&t=${Math.floor(currentTime)}${
          customBackend ? `&backend=${encodeURIComponent(customBackend)}` : ''
        }`
      : `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`;

  return (
    <div
      className={
        isMinimized
          ? 'fixed bottom-[68px] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-16px)] max-w-[464px]'
          : isPseudoFullscreen
          ? 'fixed inset-0 w-screen h-[100dvh] z-[100] bg-black overflow-hidden'
          : 'fixed inset-0 z-50 flex justify-center bg-[#0B0E14]/95 backdrop-blur-md'
      }
    >
      <div
        ref={scrollContainerRef}
        className={
          isMinimized
            ? 'w-full rounded-2xl bg-[#151A24]/95 backdrop-blur-xl border border-white/[0.1] shadow-2xl overflow-hidden flex items-center gap-2.5 p-2'
            : isPseudoFullscreen
            ? 'w-full h-full bg-black overflow-hidden'
            : 'w-full max-w-[480px] h-full flex flex-col bg-[#0B0E14] border-x border-white/[0.06] overflow-y-auto no-scrollbar'
        }
      >
        {/* Top bar (full mode only, hidden in pseudo-fullscreen) */}
        {!isMinimized && !isPseudoFullscreen && (
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06] bg-[#0B0E14]/90 backdrop-blur-md sticky top-0 z-20">
            <button
              type="button"
              onClick={() => {
                setIsPseudoFullscreen(false);
                requestTelegramFullscreen(false);
                onMinimizeChange(true);
                triggerHaptic('light');
              }}
              aria-label="Свернуть в мини-плеер"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <ChevronDown className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
              <ShieldCheck className="h-4 w-4 text-cyan-400" />
              <span>
                {loadingSegments
                  ? 'Поиск сегментов SponsorBlock...'
                  : `SponsorBlock · ${segments.length} сегм.`}
              </span>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Закрыть плеер"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}

        {/* Video Element Shell — always mounted to keep playback continuous */}
        <div
          ref={playerShellRef}
          className={
            isMinimized
              ? 'relative w-24 aspect-video rounded-xl overflow-hidden bg-black shrink-0 cursor-pointer'
              : isFullscreen
              ? 'relative w-full h-full bg-black shrink-0 select-none overflow-hidden'
              : 'relative w-full aspect-video bg-black shrink-0 select-none overflow-hidden'
          }
          onClick={isMinimized ? () => onMinimizeChange(false) : undefined}
        >
          {playerEngine === 'youtube' ? (
            <div
              ref={ytContainerRef}
              className={`absolute inset-0 w-full h-full bg-black yt-player-host ${
                isMinimized ? 'pointer-events-none' : ''
              }`}
            />
          ) : (
            activeStreamUrl && (
              <video
                ref={videoRef}
                src={activeStreamUrl}
                poster={video.thumbnail || undefined}
                playsInline
                muted={isMuted}
                preload="auto"
                onLoadedMetadata={handleLoadedMetadata}
                onLoadedData={() => {
                  hasStreamLoadedRef.current = true;
                  setIsBuffering(false);
                }}
                onPlaying={() => {
                  hasStreamLoadedRef.current = true;
                  setIsBuffering(false);
                  setIsPlaying(true);
                  setVideoEnded(false);
                  setNextCountdown(null);
                }}
                onTimeUpdate={handleTimeUpdate}
                onPlay={() => {
                  setIsPlaying(true);
                  setIsBuffering(false);
                  setVideoEnded(false);
                  setNextCountdown(null);
                }}
                onPause={() => {
                  setIsPlaying(false);
                  setIsBuffering(false);
                  if (videoRef.current && video) {
                    onProgressUpdate(
                      video,
                      videoRef.current.currentTime,
                      videoRef.current.duration || video.duration
                    );
                  }
                }}
                onWaiting={() => {
                  if (hasStreamLoadedRef.current) setIsBuffering(true);
                }}
                onCanPlay={() => {
                  hasStreamLoadedRef.current = true;
                  setIsBuffering(false);
                }}
                onError={(e) => {
                  const err = e.currentTarget.error;
                  handleHtml5StreamFailure(
                    'Запущен встроенный плеер для выбранного ролика со SponsorBlock.',
                    err ? { code: err.code, message: err.message } : null
                  );
                }}
                onEnded={handleVideoEnded}
                className="absolute inset-0 h-full w-full object-contain bg-black"
              />
            )
          )}

          {/* Full Player Interactive Overlay */}
          {!isMinimized && (
            <>
              {/* Left & Right Double-Tap Seek Zones */}
              <div
                className={`absolute inset-0 flex ${
                  allowFirstIframeTap ? 'pointer-events-none' : ''
                }`}
              >
                <div
                  onClick={(e) => handleZoneTap('left', e)}
                  className="w-1/2 h-full relative cursor-pointer"
                >
                  {seekFeedback?.side === 'left' && (
                    <div className="absolute inset-y-4 left-4 right-8 rounded-2xl bg-white/10 backdrop-blur-sm flex flex-col items-center justify-center text-white animate-pulse">
                      <RotateCcw className="h-6 w-6 mb-1" />
                      <span className="font-mono text-xs font-bold">-10 сек</span>
                    </div>
                  )}
                </div>

                <div
                  onClick={(e) => handleZoneTap('right', e)}
                  className="w-1/2 h-full relative cursor-pointer"
                >
                  {seekFeedback?.side === 'right' && (
                    <div className="absolute inset-y-4 left-8 right-4 rounded-2xl bg-white/10 backdrop-blur-sm flex flex-col items-center justify-center text-white animate-pulse">
                      <FastForward className="h-6 w-6 mb-1" />
                      <span className="font-mono text-xs font-bold">+10 сек</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Buffering spinner */}
              {isBuffering && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-12 w-12 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-blue-400">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                </div>
              )}

              {/* End-of-Video "Up Next" Card Overlay */}
              {videoEnded && relatedVideos[0] && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
                >
                  <div className="w-full max-w-[340px] rounded-2xl bg-[#151A24] border border-white/10 p-3 space-y-2.5 shadow-2xl">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-cyan-300">
                      <span className="inline-flex items-center gap-1.5">
                        <SkipForward className="h-3.5 w-3.5" />
                        {nextCountdown !== null
                          ? `Следующее видео через ${nextCountdown}с`
                          : 'Следующее видео'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNextCountdown(null);
                          setVideoEnded(false);
                          seekUnified(0);
                          if (playerEngine === 'youtube') {
                            ytPlayerRef.current?.playVideo();
                          } else {
                            videoRef.current?.play().catch(() => {});
                          }
                        }}
                        className="text-slate-400 hover:text-white transition-colors"
                      >
                        Повторить
                      </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {relatedVideos[0].thumbnail ? (
                        <img
                          src={relatedVideos[0].thumbnail}
                          alt={relatedVideos[0].title}
                          className="w-24 aspect-video rounded-lg object-cover bg-slate-800 shrink-0"
                        />
                      ) : (
                        <div className="w-24 aspect-video rounded-lg bg-slate-800 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-100 line-clamp-2 leading-snug">
                          {relatedVideos[0].title}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {relatedVideos[0].channelName}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePlayRelated(relatedVideos[0])}
                        className="flex-1 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Смотреть сейчас</span>
                      </button>
                      {nextCountdown !== null && (
                        <button
                          type="button"
                          onClick={() => setNextCountdown(null)}
                          className="min-h-[38px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-xs font-medium transition-colors"
                        >
                          Отмена
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Center Play/Pause Button */}
              {showControls && !isBuffering && !videoEnded && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePlay();
                    }}
                    aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                    className="pointer-events-auto h-14 w-14 rounded-full bg-[#0B0E14]/75 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:scale-105 active:scale-95 transition-transform shadow-xl"
                  >
                    {isPlaying ? (
                      <Pause className="h-6 w-6 fill-current" />
                    ) : (
                      <Play className="h-6 w-6 fill-current ml-0.5" />
                    )}
                  </button>
                </div>
              )}

              {/* SponsorBlock Skip Toast */}
              {skipToast && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between gap-2 rounded-xl bg-[#0B0E14]/90 backdrop-blur-md border border-yellow-400/35 px-3 py-2 shadow-lg"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="h-4 w-4 text-yellow-400 shrink-0" />
                    <span className="text-xs font-medium text-slate-100 truncate">
                      {skipToast.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleUndoSkip}
                    className="shrink-0 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-semibold text-cyan-300 transition-colors"
                  >
                    Вернуть
                  </button>
                </div>
              )}

              {/* Bottom Controls Overlay */}
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 pt-8 pb-2.5 transition-opacity duration-200 ${
                  showControls || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                {/* Interactive Progress Bar with SponsorBlock Colored Markers */}
                <div
                  ref={timelineRef}
                  role="slider"
                  aria-label="Шкала воспроизведения"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(effectiveDuration)}
                  aria-valuenow={Math.round(currentTime)}
                  tabIndex={0}
                  onClick={(e) => seekFromClientX(e.clientX)}
                  onTouchStart={(e) => {
                    if (e.touches[0]) seekFromClientX(e.touches[0].clientX);
                  }}
                  onTouchMove={(e) => {
                    if (e.touches[0]) seekFromClientX(e.touches[0].clientX);
                  }}
                  className="relative h-5 flex items-center cursor-pointer group"
                >
                  <div className="relative w-full h-1.5 group-hover:h-2 transition-all rounded-full bg-white/20 overflow-hidden">
                    {/* Buffered track */}
                    <div
                      className="absolute inset-y-0 left-0 bg-white/25"
                      style={{ width: `${bufferedPercent}%` }}
                    />

                    {/* Played track */}
                    <div
                      className="absolute inset-y-0 left-0 bg-gradient-to-r from-blue-500 to-cyan-400"
                      style={{ width: `${progressPercent}%` }}
                    />

                    {/* SponsorBlock segments overlaid on timeline */}
                    {segments.map((seg) => {
                      const leftPct = Math.min(
                        100,
                        Math.max(0, (seg.start / effectiveDuration) * 100)
                      );
                      const widthPct = Math.min(
                        100 - leftPct,
                        Math.max(0.8, ((seg.end - seg.start) / effectiveDuration) * 100)
                      );
                      const meta = CATEGORY_META[seg.category];
                      return (
                        <div
                          key={seg.uuid}
                          title={`${meta.label} (${formatDuration(seg.start)}–${formatDuration(
                            seg.end
                          )})`}
                          className={`absolute inset-y-0 ${meta.colorClass} opacity-95`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Scrubber Thumb */}
                  <div
                    className="absolute h-3.5 w-3.5 -ml-1.5 rounded-full bg-white shadow-md ring-2 ring-blue-500 pointer-events-none"
                    style={{ left: `${progressPercent}%` }}
                  />
                </div>

                {/* Controls Row */}
                <div className="mt-1 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={isPlaying ? 'Пауза' : 'Играть'}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-white hover:bg-white/10 transition-colors"
                    >
                      {isPlaying ? (
                        <Pause className="h-4.5 w-4.5 fill-current" />
                      ) : (
                        <Play className="h-4.5 w-4.5 fill-current" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMuted((m) => !m);
                        triggerHaptic('light');
                      }}
                      aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 transition-colors"
                    >
                      {isMuted ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>

                    <span className="ml-1 font-mono text-[11px] text-slate-200 tabular-nums whitespace-nowrap">
                      {formatDuration(currentTime)} / {formatDuration(effectiveDuration)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 relative">
                    {/* Speed selector */}
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMenu((prev) => (prev === 'speed' ? null : 'speed'))
                      }
                      className="min-h-[36px] px-2 rounded-lg text-xs font-mono font-semibold text-slate-200 hover:bg-white/10 transition-colors"
                    >
                      {playbackSpeed}x
                    </button>

                    {/* Quality selector */}
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMenu((prev) => (prev === 'quality' ? null : 'quality'))
                      }
                      className="min-h-[36px] px-2 rounded-lg text-xs font-mono font-semibold text-cyan-300 hover:bg-white/10 transition-colors"
                    >
                      {quality}
                    </button>

                    {/* PiP */}
                    <button
                      type="button"
                      onClick={handlePictureInPicture}
                      aria-label="Картинка в картинке"
                      title="Картинка в картинке"
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 transition-colors"
                    >
                      <PictureInPicture2 className="h-4 w-4" />
                    </button>

                    {/* Fullscreen */}
                    <button
                      type="button"
                      onClick={handleFullscreen}
                      aria-label={isFullscreen ? 'Выйти из полноэкранного режима' : 'На весь экран'}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 transition-colors"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="h-4 w-4" />
                      ) : (
                        <Maximize2 className="h-4 w-4" />
                      )}
                    </button>

                    {/* Speed Popover */}
                    {openMenu === 'speed' && (
                      <div className="absolute bottom-11 right-16 rounded-xl bg-[#151A24] border border-white/10 p-1.5 shadow-xl flex flex-col gap-0.5 z-30">
                        {SPEED_OPTIONS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => handleSpeedSelect(sp)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono text-left transition-colors ${
                              playbackSpeed === sp
                                ? 'bg-blue-600 text-white font-semibold'
                                : 'text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Quality Popover */}
                    {openMenu === 'quality' && (
                      <div className="absolute bottom-11 right-4 rounded-xl bg-[#151A24] border border-white/10 p-1.5 shadow-xl flex flex-col gap-0.5 z-30">
                        {QUALITY_OPTIONS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => handleQualitySelect(q)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono text-left transition-colors ${
                              quality === q
                                ? 'bg-cyan-600 text-white font-semibold'
                                : 'text-slate-300 hover:bg-white/10'
                            }`}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Minimized Mode Info & Controls */}
        {isMinimized && (
          <>
            <button
              type="button"
              onClick={() => onMinimizeChange(false)}
              className="flex-1 min-w-0 text-left"
            >
              <p className="text-xs font-semibold text-slate-100 truncate">
                {video.title}
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {video.channelName} · {formatDuration(currentTime)}
              </p>
            </button>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white hover:bg-white/[0.08]"
              >
                {isPlaying ? (
                  <Pause className="h-4.5 w-4.5 fill-current" />
                ) : (
                  <Play className="h-4.5 w-4.5 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Закрыть мини-плеер"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
          </>
        )}

        {/* Full Player Details & SponsorBlock Segment Breakdown */}
        {!isMinimized && !isPseudoFullscreen && (
          <div className="p-4 space-y-4 pb-8">
            {streamNotice && (
              <div className="rounded-xl bg-blue-500/10 border border-blue-400/25 px-3 py-2 text-xs text-blue-200 leading-relaxed">
                {streamNotice}
              </div>
            )}

            {pipError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 text-xs text-amber-200 leading-relaxed">
                {pipError}
              </div>
            )}

            {pipHelperVisible && (
              <div className="rounded-2xl bg-[#151A24] border border-cyan-400/30 p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {playerEngine === 'html5'
                      ? 'Встроенный WebView или мобильный браузер не разрешил кнопку PiP напрямую. Откройте системный экран видео и нажмите «Домой» на телефоне (Android/iOS свернёт видео в окно):'
                      : 'Мобильный браузер не позволяет свернуть встроенный плеер YouTube поверх других приложений. Выберите удобный вариант:'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPipHelperVisible(false)}
                    aria-label="Скрыть подсказку PiP"
                    className="text-slate-400 hover:text-white p-1"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {playerEngine === 'html5' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const el = videoRef.current as (HTMLVideoElement & {
                          webkitEnterFullscreen?: () => void;
                          webkitRequestFullscreen?: () => Promise<void> | void;
                        }) | null;
                        if (!el) return;
                        try {
                          if (el.paused) {
                            userPausedRef.current = false;
                            void el.play().catch(() => {});
                          }
                          if (typeof el.webkitEnterFullscreen === 'function') {
                            el.webkitEnterFullscreen();
                          } else if (typeof el.requestFullscreen === 'function') {
                            await el.requestFullscreen();
                          } else if (typeof el.webkitRequestFullscreen === 'function') {
                            await el.webkitRequestFullscreen();
                          }
                          setPipHelperVisible(false);
                          setStreamNotice(
                            'Нажмите «Домой» (или свайп вверх) в системном полноэкранном плеере, чтобы свернуть видео в окно.'
                          );
                        } catch {
                          setPipError('Не удалось открыть системный плеер в этом окне. Нажмите «Открыть в браузере».');
                        }
                        triggerHaptic('light');
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-colors"
                    >
                      Системный экран (для PiP)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPipHelperVisible(false);
                      onMinimizeChange(true);
                      triggerHaptic('light');
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                  >
                    Мини-плеер ClearStream
                  </button>
                  {playerEngine === 'youtube' && (
                    <a
                      href={`https://m.youtube.com/watch?v=${encodeURIComponent(
                        video.videoId
                      )}&t=${Math.floor(currentTime)}s`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        ytPlayerRef.current?.pauseVideo();
                        const ytUrl = `https://m.youtube.com/watch?v=${encodeURIComponent(
                          video.videoId
                        )}&t=${Math.floor(currentTime)}s`;
                        if (openInExternalBrowser(ytUrl)) {
                          e.preventDefault();
                        }
                        triggerHaptic('light');
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-cyan-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Открыть на YouTube (для PiP)</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            <div>
              <h1 className="text-lg font-bold leading-snug text-slate-100">
                {video.title}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>{video.views}</span>
                <span aria-hidden="true">·</span>
                <span>{video.publishedAt}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-300">{quality}</span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                    playerEngine === 'html5'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                  }`}
                >
                  {playerEngine === 'html5' ? 'Прямой MP4' : 'YouTube-плеер'}
                </span>
              </div>
            </div>

            {/* Channel & Actions Row */}
            <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="h-10 w-10 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white"
                    style={{ backgroundColor: video.channelAccent || '#3B82F6' }}
                  >
                    {video.channelAvatar}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">
                      {video.channelName}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Без рекламы и трекеров
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSave(video);
                      triggerHaptic('light');
                    }}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                      isSaved
                        ? 'bg-blue-500/15 border-blue-400/40 text-blue-300'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                    <span>{isSaved ? 'Сохранено' : 'Сохранить'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleSubscribe(video);
                      triggerHaptic('light');
                    }}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      isSubscribed
                        ? 'bg-white/[0.08] text-slate-200'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {isSubscribed ? (
                      <>
                        <UserCheck className="h-3.5 w-3.5 text-cyan-400" />
                        <span>В подписках</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Подписаться</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-white/[0.05] flex items-center justify-between gap-2">
                <a
                  href={externalBrowserUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (playerEngine === 'youtube') {
                      ytPlayerRef.current?.pauseVideo();
                    } else {
                      videoRef.current?.pause();
                    }
                    if (openInExternalBrowser(externalBrowserUrl)) {
                      e.preventDefault();
                    }
                    triggerHaptic('light');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span>Открыть в браузере (для PiP и фона)</span>
                </a>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                    playerEngine === 'html5'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                  }`}
                >
                  {playerEngine === 'html5'
                    ? 'Прямой MP4-поток'
                    : 'YouTube-плеер (без PiP на телефоне)'}
                </span>
              </div>
            </div>

            {/* SponsorBlock Timeline Inspector */}
            <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-xs font-semibold text-slate-100">
                    Разметка SponsorBlock
                  </h3>
                </div>
                <span className="text-[11px] text-slate-400">
                  {segmentsSource === 'api'
                    ? 'База sponsor.ajay.app'
                    : 'Демо-разметка [5–15с, 35–50с]'}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-yellow-400" />
                  Реклама
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-purple-500" />
                  Самореклама
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-cyan-400" />
                  Вступление / призыв
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {segments.length === 0 ? (
                  <div className="rounded-xl bg-[#0B0E14]/70 border border-white/[0.05] px-3 py-2.5 text-xs text-slate-400">
                    {loadingSegments
                      ? 'Загрузка разметки SponsorBlock...'
                      : 'В базе sponsor.ajay.app для этого видео пока нет отмеченных рекламных вставок.'}
                  </div>
                ) : (
                  segments.map((seg) => {
                    const meta = CATEGORY_META[seg.category];
                    const active = isCategoryEnabled(seg.category);
                    return (
                      <div
                        key={seg.uuid}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#0B0E14]/70 border border-white/[0.05] px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`h-2.5 w-2.5 rounded-full shrink-0 ${meta.colorClass}`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-200 truncate">
                              {meta.label}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDuration(seg.start)} – {formatDuration(seg.end)} ·{' '}
                              {active ? 'Автопропуск вкл.' : 'Отключено в настройках'}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            ignoredSegmentsRef.current.delete(seg.uuid);
                            const previewStart = Math.max(0, seg.start - 2);
                            seekUnified(previewStart);
                            if (playerEngine === 'youtube') {
                              try {
                                ytPlayerRef.current?.playVideo();
                              } catch {
                                // ignore
                              }
                            } else {
                              videoRef.current?.play().catch(() => {});
                            }
                            triggerHaptic('light');
                          }}
                          className="shrink-0 rounded-lg bg-white/[0.06] hover:bg-blue-500/20 px-2.5 py-1.5 text-[11px] font-medium text-blue-300 transition-colors whitespace-nowrap"
                        >
                          Тест за 2с
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Description */}
            <div className="rounded-2xl bg-[#151A24]/60 border border-white/[0.05] p-3.5">
              <p className="text-xs leading-relaxed text-slate-300">
                {video.description}
              </p>
            </div>

            {/* Related / Recommended Videos Feed */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListVideo className="h-4 w-4 text-blue-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Похожие видео
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAutoplayNext((prev) => !prev);
                    triggerHaptic('light');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                    autoplayNext
                      ? 'bg-blue-500/15 border-blue-400/35 text-blue-300'
                      : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                  }`}
                >
                  <SkipForward className="h-3 w-3" />
                  <span>Автопереход: {autoplayNext ? 'вкл' : 'выкл'}</span>
                </button>
              </div>

              {loadingRelated ? (
                <div className="flex items-center gap-2 rounded-2xl bg-[#151A24] border border-white/[0.06] px-3.5 py-4 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-400 shrink-0" />
                  <span>Подбираем похожие ролики...</span>
                </div>
              ) : relatedVideos.length > 0 ? (
                <div className="space-y-2.5">
                  {relatedVideos.map((item) => {
                    const isOpening = openingRelatedId === item.videoId;
                    return (
                      <button
                        key={item.videoId}
                        type="button"
                        onClick={() => handlePlayRelated(item)}
                        disabled={isOpening}
                        className="w-full text-left flex gap-3 rounded-2xl bg-[#151A24] hover:bg-[#1A202C] border border-white/[0.06] p-2 transition-colors group"
                      >
                        <div className="relative w-36 aspect-video rounded-xl overflow-hidden bg-slate-900 shrink-0">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              loading="lazy"
                              className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center bg-slate-800 text-slate-500">
                              <Play className="h-5 w-5" />
                            </div>
                          )}
                          <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums">
                            {formatDuration(item.duration)}
                          </span>
                          {isOpening && (
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                              <Loader2 className="h-5 w-5 animate-spin text-blue-400" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 py-0.5 flex flex-col justify-between">
                          <p className="text-xs font-semibold text-slate-100 line-clamp-2 leading-snug group-hover:text-blue-300 transition-colors">
                            {item.title}
                          </p>
                          <div className="space-y-0.5">
                            <p className="text-[11px] font-medium text-slate-400 truncate">
                              {item.channelName}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {item.views}
                              {item.publishedAt ? ` · ${item.publishedAt}` : ''}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-4 text-xs text-slate-400 text-center">
                  Похожие видео не найдены. Попробуйте воспользоваться поиском на главной вкладке.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
