export type TabId = 'home' | 'subscriptions' | 'library' | 'settings';

export type VideoCategory =
  | 'Все'
  | 'Технологии'
  | 'Крипта и Финансы'
  | 'Подкасты'
  | 'Развлечения';

export type SponsorCategory =
  | 'sponsor'
  | 'selfpromo'
  | 'interaction'
  | 'intro'
  | 'outro';

export interface SponsorSegment {
  uuid: string;
  category: SponsorCategory;
  start: number;
  end: number;
  actionType: string;
}

export interface SponsorBlockSettings {
  sponsor: boolean;
  selfpromo: boolean;
  interaction: boolean;
  introOutro: boolean;
}

export interface VideoItem {
  videoId: string;
  title: string;
  channelId: string;
  channelName: string;
  channelAvatar: string;
  channelAccent: string;
  views: string;
  publishedAt: string;
  duration: number;
  thumbnail: string;
  streamUrl: string;
  isFallbackStream?: boolean;
  category: Exclude<VideoCategory, 'Все'>;
  description: string;
}

export interface ChannelSubscription {
  channelId: string;
  title: string;
  url: string;
  accent: string;
  importedAt: string;
}

export interface WatchHistoryEntry {
  video: VideoItem;
  progressSeconds: number;
  duration: number;
  updatedAt: number;
}

export type ProPlanId = 'monthly' | 'lifetime';

export interface UserProfileState {
  isPro: boolean;
  proPlan: ProPlanId | null;
  proActivatedAt: string | null;
  savedSeconds: number;
  skippedCount: number;
  sponsorSettings: SponsorBlockSettings;
  subscriptions: ChannelSubscription[];
  watchLater: VideoItem[];
  history: WatchHistoryEntry[];
}

export type PlaybackSpeed = 1 | 1.25 | 1.5 | 2;
export type PlaybackQuality = '1080p' | '720p' | '480p';
