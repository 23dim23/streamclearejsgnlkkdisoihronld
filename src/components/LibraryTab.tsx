import { Bookmark, Clock } from 'lucide-react';
import { VideoItem, WatchHistoryEntry } from '../types/app';
import { VideoCard } from './VideoCard';

interface LibraryTabProps {
  history: WatchHistoryEntry[];
  watchLater: VideoItem[];
  isWatchLater: (videoId: string) => boolean;
  onPlayVideo: (video: VideoItem, startAt?: number) => void;
  onToggleWatchLater: (video: VideoItem) => void;
  onRemoveHistory: (videoId: string) => void;
}

export function LibraryTab({
  history,
  watchLater,
  isWatchLater,
  onPlayVideo,
  onToggleWatchLater,
  onRemoveHistory,
}: LibraryTabProps) {
  return (
    <div className="space-y-6">
      {/* Continue Watching */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-cyan-400" />
            <h2 className="text-base font-bold text-slate-100">
              Продолжить просмотр
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {history.length}
          </span>
        </div>

        {history.length > 0 ? (
          <div className="space-y-3.5">
            {history.map((entry) => (
              <VideoCard
                key={entry.video.videoId}
                video={entry.video}
                isSaved={isWatchLater(entry.video.videoId)}
                progressSeconds={entry.progressSeconds}
                onPlay={onPlayVideo}
                onToggleSave={onToggleWatchLater}
                onRemoveHistory={onRemoveHistory}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-5 text-center">
            <p className="text-sm font-medium text-slate-300">
              История просмотров пока пуста
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Таймкод остановки сохраняется автоматически, чтобы вы могли вернуться к видео в любой момент.
            </p>
          </div>
        )}
      </section>

      {/* Watch Later */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-blue-400" />
            <h2 className="text-base font-bold text-slate-100">
              Смотреть позже
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {watchLater.length}
          </span>
        </div>

        {watchLater.length > 0 ? (
          <div className="space-y-3.5">
            {watchLater.map((video) => (
              <VideoCard
                key={video.videoId}
                video={video}
                isSaved={true}
                onPlay={onPlayVideo}
                onToggleSave={onToggleWatchLater}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-5 text-center">
            <p className="text-sm font-medium text-slate-300">
              Список «Смотреть позже» пуст
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Нажмите на иконку закладки в карточке или внутри плеера, чтобы сохранить видео.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
