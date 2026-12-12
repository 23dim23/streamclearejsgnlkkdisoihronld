import { useState } from 'react';
import { Bookmark, Play, ShieldCheck, Trash2 } from 'lucide-react';
import { VideoItem } from '../types/app';
import { formatDuration } from '../services/videoService';

interface VideoCardProps {
  video: VideoItem;
  isSaved: boolean;
  progressSeconds?: number;
  onPlay: (video: VideoItem, startAt?: number) => void;
  onToggleSave: (video: VideoItem) => void;
  onRemoveHistory?: (videoId: string) => void;
}

export function VideoCard({
  video,
  isSaved,
  progressSeconds,
  onPlay,
  onToggleSave,
  onRemoveHistory,
}: VideoCardProps) {
  const [imgError, setImgError] = useState(false);

  const progressRatio =
    typeof progressSeconds === 'number' && video.duration > 0
      ? Math.min(100, Math.max(0, (progressSeconds / video.duration) * 100))
      : null;

  return (
    <article className="group rounded-2xl bg-[#151A24] border border-white/[0.06] overflow-hidden transition-colors duration-150 hover:border-white/[0.12]">
      <div
        role="button"
        tabIndex={0}
        onClick={() => onPlay(video, progressSeconds)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlay(video, progressSeconds);
          }
        }}
        className="relative aspect-video w-full overflow-hidden bg-[#0F131C] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {!imgError && video.thumbnail ? (
          <img
            src={video.thumbnail}
            alt={video.title}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#151A24] via-[#101828] to-[#0B0E14] px-4 text-center">
            <div className="h-11 w-11 rounded-full bg-blue-500/15 border border-blue-400/30 flex items-center justify-center text-blue-400">
              <Play className="h-5 w-5 fill-current ml-0.5" />
            </div>
            <span className="text-xs font-medium text-slate-300 line-clamp-1">
              {video.title}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-lg bg-[#0B0E14]/80 backdrop-blur-md border border-cyan-400/25 px-2 py-1 text-[11px] font-medium text-cyan-300">
          <ShieldCheck className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
          <span>SponsorBlock активен</span>
        </div>

        <div className="absolute bottom-2.5 right-2.5 rounded-md bg-[#0B0E14]/85 backdrop-blur-sm px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-100 tabular-nums">
          {formatDuration(video.duration)}
        </div>

        {progressRatio !== null && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
            <div
              className="h-full bg-gradient-to-r from-blue-500 to-cyan-400"
              style={{ width: `${progressRatio}%` }}
            />
          </div>
        )}
      </div>

      <div className="p-3.5 flex items-start gap-3">
        <div
          className="h-9 w-9 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white border border-white/10"
          style={{ backgroundColor: video.channelAccent || '#3B82F6' }}
          aria-hidden="true"
        >
          {video.channelAvatar}
        </div>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onPlay(video, progressSeconds)}
            className="text-left w-full focus-visible:outline-none"
          >
            <h3 className="text-[15px] font-semibold leading-snug text-slate-100 line-clamp-2 group-hover:text-blue-300 transition-colors">
              {video.title}
            </h3>
          </button>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-400">
            <span className="font-medium text-slate-300 truncate max-w-[140px]">
              {video.channelName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{video.views}</span>
            <span aria-hidden="true">·</span>
            <span>{video.publishedAt}</span>
          </div>

          {typeof progressSeconds === 'number' && progressSeconds > 0 && (
            <p className="mt-1 text-[11px] font-mono text-cyan-400 tabular-nums">
              Остановлено на {formatDuration(progressSeconds)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 -mr-1.5 -mt-1">
          <button
            type="button"
            onClick={() => onToggleSave(video)}
            aria-label={isSaved ? 'Удалить из Смотреть позже' : 'Сохранить в Смотреть позже'}
            title={isSaved ? 'Сохранено' : 'Сохранить'}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
              isSaved
                ? 'text-blue-400 bg-blue-500/10'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
            }`}
          >
            <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
          </button>

          {onRemoveHistory && (
            <button
              type="button"
              onClick={() => onRemoveHistory(video.videoId)}
              aria-label="Удалить из истории"
              title="Удалить из истории"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
