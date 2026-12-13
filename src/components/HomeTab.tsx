import React, { useMemo, useState } from 'react';
import { Loader2, Play, RotateCcw, Search, X } from 'lucide-react';
import { VideoCategory, VideoItem } from '../types/app';
import { API_CONFIG } from '../config/api';
import {
  extractYouTubeVideoId,
  fetchVideoStream,
  searchYouTubeVideos,
} from '../services/videoService';
import { triggerHaptic } from '../utils/telegram';
import { VideoCard } from './VideoCard';

interface HomeTabProps {
  videos: VideoItem[];
  isWatchLater: (videoId: string) => boolean;
  onPlayVideo: (video: VideoItem, startAt?: number) => void;
  onToggleWatchLater: (video: VideoItem) => void;
}

const CATEGORIES: VideoCategory[] = [
  'Все',
  'Технологии',
  'Крипта и Финансы',
  'Подкасты',
  'Развлечения',
];

export function HomeTab({
  videos,
  isWatchLater,
  onPlayVideo,
  onToggleWatchLater,
}: HomeTabProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<VideoCategory>('Все');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [openingVideoId, setOpeningVideoId] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  const [remoteSearchResults, setRemoteSearchResults] = useState<VideoItem[] | null>(
    null
  );
  const [remoteSearchQuery, setRemoteSearchQuery] = useState<string>('');
  const [searchSource, setSearchSource] = useState<
    'backend' | 'edge' | 'public-api' | 'local' | null
  >(null);

  const detectedVideoId = useMemo(() => extractYouTubeVideoId(query), [query]);

  const localFilteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return videos.filter((video) => {
      const matchesCat =
        activeCategory === 'Все' || video.category === activeCategory;
      if (!matchesCat) return false;
      if (!q || detectedVideoId) return true;
      return (
        video.title.toLowerCase().includes(q) ||
        video.channelName.toLowerCase().includes(q) ||
        video.category.toLowerCase().includes(q)
      );
    });
  }, [videos, activeCategory, query, detectedVideoId]);

  const displayedVideos =
    remoteSearchResults !== null ? remoteSearchResults : localFilteredVideos;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setUrlError(null);

    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteSearchResults(null);
      setRemoteSearchQuery('');
      setSearchSource(null);
      return;
    }

    setIsLoadingUrl(true);
    triggerHaptic('light');

    try {
      if (detectedVideoId) {
        const video = await fetchVideoStream(trimmed);
        onPlayVideo(video);
      } else {
        const res = await searchYouTubeVideos(trimmed);
        setRemoteSearchResults(res.videos);
        setRemoteSearchQuery(trimmed);
        setSearchSource(res.source);
      }
    } catch (err) {
      setUrlError(
        err instanceof Error ? err.message : 'Не удалось выполнить запрос'
      );
    } finally {
      setIsLoadingUrl(false);
    }
  };

  const handleCardPlay = async (video: VideoItem, startAt?: number) => {
    const isStaticSample =
      !video.streamUrl ||
      video.streamUrl.includes('media.w3.org/') ||
      video.streamUrl.includes('download.blender.org/') ||
      video.streamUrl.includes('vjs.zencdn.net/');

    if (video.streamUrl && (API_CONFIG.USE_MOCK_DATA || !isStaticSample)) {
      onPlayVideo(video, startAt);
      return;
    }

    setOpeningVideoId(video.videoId);
    setUrlError(null);
    triggerHaptic('light');
    try {
      const resolved = await fetchVideoStream(video.videoId, video);
      onPlayVideo(resolved, startAt);
    } catch (err) {
      setUrlError(
        err instanceof Error ? err.message : 'Не удалось открыть видео'
      );
    } finally {
      setOpeningVideoId(null);
    }
  };

  const resetSearch = () => {
    setQuery('');
    setRemoteSearchResults(null);
    setRemoteSearchQuery('');
    setSearchSource(null);
    setUrlError(null);
  };

  return (
    <div className="space-y-4">
      {/* Search & Direct YouTube URL Bar */}
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="relative flex items-center rounded-2xl bg-[#151A24] border border-white/[0.08] focus-within:border-blue-500/60 transition-colors">
          <Search className="h-4.5 w-4.5 text-slate-400 ml-3.5 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              if (urlError) setUrlError(null);
              if (!val.trim()) {
                setRemoteSearchResults(null);
                setRemoteSearchQuery('');
                setSearchSource(null);
              }
            }}
            placeholder="Поиск по YouTube или ссылка youtu.be..."
            aria-label="Поиск видео на YouTube или прямая ссылка"
            className="w-full bg-transparent px-3 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={resetSearch}
              aria-label="Очистить поиск"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={isLoadingUrl}
          className={`w-full min-h-[44px] rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
            detectedVideoId || query.trim().length > 0
              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-lg shadow-blue-600/20 hover:brightness-110'
              : 'bg-[#151A24] border border-white/[0.08] text-slate-200 hover:border-blue-500/40'
          }`}
        >
          {isLoadingUrl ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {detectedVideoId ? 'Загрузка потока...' : 'Поиск на YouTube...'}
              </span>
            </>
          ) : detectedVideoId ? (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>Смотреть без рекламы (ID: {detectedVideoId})</span>
            </>
          ) : (
            <>
              <Search className="h-4 w-4" />
              <span>
                {query.trim()
                  ? `Найти на YouTube: «${query.trim().slice(0, 22)}»`
                  : 'Найти на YouTube или открыть ссылку'}
              </span>
            </>
          )}
        </button>

        {urlError && <p className="text-xs text-rose-400 px-1">{urlError}</p>}
      </form>

      {/* Active Search Result Bar or Category Tabs */}
      {remoteSearchResults !== null ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#151A24] border border-white/[0.06] px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-200 truncate">
              Поиск: «{remoteSearchQuery}» ({remoteSearchResults.length})
            </p>
            <p className="text-[11px] text-slate-400">
              {searchSource === 'local'
                ? 'Локальная лента (внешний поиск YouTube недоступен в этом окружении)'
                : 'Результаты из YouTube'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetSearch}
            className="shrink-0 flex items-center gap-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Сбросить</span>
          </button>
        </div>
      ) : (
        <div
          role="tablist"
          aria-label="Категории видео"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
        >
          {CATEGORIES.map((category) => {
            const isActive = activeCategory === category;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveCategory(category);
                  triggerHaptic('light');
                }}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                    : 'bg-[#151A24] text-slate-400 border border-white/[0.06] hover:text-slate-200'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      )}

      {/* Video Feed */}
      {openingVideoId && (
        <div className="flex items-center gap-2 rounded-xl bg-blue-500/10 border border-blue-400/25 px-3 py-2 text-xs text-blue-300">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>Получение видеопотока и сегментов SponsorBlock...</span>
        </div>
      )}

      {displayedVideos.length > 0 ? (
        <div className="space-y-3.5">
          {displayedVideos.map((video) => (
            <VideoCard
              key={video.videoId}
              video={video}
              isSaved={isWatchLater(video.videoId)}
              onPlay={handleCardPlay}
              onToggleSave={onToggleWatchLater}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-6 text-center space-y-2.5">
          <p className="text-sm font-semibold text-slate-200">
            {query.trim()
              ? 'Нажмите «Найти на YouTube» выше для поиска по всему YouTube'
              : 'В этой категории пока нет видео'}
          </p>
          <p className="text-xs text-slate-400 leading-relaxed">
            Вы также можете вставить любую прямую ссылку вида{' '}
            <span className="font-mono text-slate-300">youtube.com/watch?v=...</span>{' '}
            или{' '}
            <span className="font-mono text-slate-300">youtu.be/...</span>
          </p>
        </div>
      )}
    </div>
  );
}
