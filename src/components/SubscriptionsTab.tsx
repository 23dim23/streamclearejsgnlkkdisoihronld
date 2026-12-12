import { useMemo, useState } from 'react';
import { ExternalLink, FileUp, Tv } from 'lucide-react';
import { ChannelSubscription, VideoItem } from '../types/app';
import { triggerHaptic } from '../utils/telegram';
import { VideoCard } from './VideoCard';

interface SubscriptionsTabProps {
  subscriptions: ChannelSubscription[];
  allVideos: VideoItem[];
  isWatchLater: (videoId: string) => boolean;
  onPlayVideo: (video: VideoItem, startAt?: number) => void;
  onToggleWatchLater: (video: VideoItem) => void;
  onOpenCsvImport: () => void;
}

export function SubscriptionsTab({
  subscriptions,
  allVideos,
  isWatchLater,
  onPlayVideo,
  onToggleWatchLater,
  onOpenCsvImport,
}: SubscriptionsTabProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);

  const subscribedIds = useMemo(
    () => new Set(subscriptions.map((s) => s.channelId)),
    [subscriptions]
  );

  const feedVideos = useMemo(() => {
    if (selectedChannelId) {
      return allVideos.filter((v) => v.channelId === selectedChannelId);
    }
    return allVideos.filter((v) => subscribedIds.has(v.channelId));
  }, [allVideos, subscribedIds, selectedChannelId]);

  const selectedChannel = useMemo(
    () => subscriptions.find((s) => s.channelId === selectedChannelId) || null,
    [subscriptions, selectedChannelId]
  );

  return (
    <div className="space-y-4">
      {/* Header + CSV Import CTA */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-100">Мои подписки</h2>
          <p className="text-xs text-slate-400 tabular-nums">
            Каналов в профиле: {subscriptions.length}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onOpenCsvImport();
          }}
          className="min-h-[42px] px-3.5 py-2 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-400/30 text-blue-300 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <FileUp className="h-4 w-4" />
          <span>Импорт из YouTube (CSV)</span>
        </button>
      </div>

      {/* Horizontal Subscribed Channels Strip */}
      <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => {
            setSelectedChannelId(null);
            triggerHaptic('light');
          }}
          className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
        >
          <div
            className={`h-13 w-13 rounded-full flex items-center justify-center border-2 transition-colors ${
              selectedChannelId === null
                ? 'border-blue-500 bg-blue-600/20 text-white'
                : 'border-white/[0.08] bg-[#151A24] text-slate-400 group-hover:text-slate-200'
            }`}
          >
            <Tv className="h-5 w-5" />
          </div>
          <span
            className={`text-[11px] font-medium truncate w-full text-center ${
              selectedChannelId === null ? 'text-blue-400' : 'text-slate-400'
            }`}
          >
            Все
          </span>
        </button>

        {subscriptions.map((sub) => {
          const isSelected = selectedChannelId === sub.channelId;
          const initials = sub.title
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join('')
            .toUpperCase();

          return (
            <button
              key={sub.channelId}
              type="button"
              onClick={() => {
                setSelectedChannelId((prev) =>
                  prev === sub.channelId ? null : sub.channelId
                );
                triggerHaptic('light');
              }}
              className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
            >
              <div
                className={`h-13 w-13 rounded-full flex items-center justify-center text-xs font-bold text-white border-2 transition-transform ${
                  isSelected
                    ? 'border-cyan-400 scale-105 shadow-md shadow-cyan-500/20'
                    : 'border-white/10 opacity-85 group-hover:opacity-100'
                }`}
                style={{ backgroundColor: sub.accent || '#3B82F6' }}
              >
                {initials || 'YT'}
              </div>
              <span
                className={`text-[11px] font-medium truncate w-full text-center ${
                  isSelected ? 'text-cyan-300' : 'text-slate-300'
                }`}
              >
                {sub.title}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filtered Video Feed */}
      {feedVideos.length > 0 ? (
        <div className="space-y-3.5">
          {feedVideos.map((video) => (
            <VideoCard
              key={video.videoId}
              video={video}
              isSaved={isWatchLater(video.videoId)}
              onPlay={onPlayVideo}
              onToggleSave={onToggleWatchLater}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-6 text-center space-y-2.5">
          <p className="text-sm font-semibold text-slate-200">
            {selectedChannel
              ? `Канал «${selectedChannel.title}» добавлен в локальный профиль`
              : 'Нет видео от выбранных каналов'}
          </p>
          <p className="text-xs text-slate-400 leading-relaxed">
            {selectedChannel
              ? 'В демо-режиме лента показывает встроенные тестовые потоки. При подключении бэкенда yt-dlp здесь появятся свежие выпуски этого канала.'
              : 'Подпишитесь на каналы или импортируйте subscriptions.csv из Google Takeout.'}
          </p>
          {selectedChannel && (
            <a
              href={selectedChannel.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 pt-1"
            >
              <span>Открыть канал на YouTube</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
