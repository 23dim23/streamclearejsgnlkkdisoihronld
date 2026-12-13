export { API_CONFIG } from './config/api';

import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Cloud, Crown, Home, Settings, Tv } from 'lucide-react';
import { DEMO_VIDEOS } from './data/mockVideos';
import { fetchVideoStream } from './services/videoService';
import { useUserProfile } from './hooks/useUserProfile';
import { ProPlanId, TabId, VideoItem } from './types/app';
import {
  getTelegramUser,
  initTelegramWebApp,
  triggerHaptic,
} from './utils/telegram';
import { HomeTab } from './components/HomeTab';
import { SubscriptionsTab } from './components/SubscriptionsTab';
import { LibraryTab } from './components/LibraryTab';
import { SettingsTab } from './components/SettingsTab';
import { CustomVideoPlayer } from './components/CustomVideoPlayer';
import { CsvImportModal } from './components/CsvImportModal';
import { ProCheckoutModal } from './components/ProCheckoutModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { setCustomBackendUrl } from './config/api';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Главная', icon: Home },
  { id: 'subscriptions', label: 'Подписки', icon: Tv },
  { id: 'library', label: 'Библиотека', icon: Bookmark },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

function ClearStreamApp() {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [playerInitialTime, setPlayerInitialTime] = useState<number>(0);
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);

  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [proModalPlan, setProModalPlan] = useState<ProPlanId | null>(null);

  const telegramUser = useMemo(() => getTelegramUser(), []);

  const {
    profile,
    authUser,
    cloudSyncStatus,
    authError,
    signInWithGoogle,
    signOutGoogle,
    toggleSponsorSetting,
    addSavedTime,
    toggleWatchLater,
    isWatchLater,
    updateWatchHistory,
    removeHistoryItem,
    toggleSubscription,
    isSubscribed,
    importSubscriptions,
    activatePro,
  } = useUserProfile();

  useEffect(() => {
    initTelegramWebApp();

    const params = new URLSearchParams(window.location.search);
    const backendParam = params.get('backend');
    if (backendParam) {
      setCustomBackendUrl(backendParam);
    }

    const vParam = params.get('v');
    const tParam = Number(params.get('t') || 0);
    if (vParam) {
      fetchVideoStream(vParam)
        .then((resolved) => {
          setPlayerInitialTime(Number.isFinite(tParam) && tParam > 0 ? tParam : 0);
          setActiveVideo(resolved);
          setIsPlayerMinimized(false);
        })
        .catch(() => {
          // ignore invalid deep-link id
        });
    }
  }, []);

  const allKnownVideos = useMemo(() => {
    const map = new Map<string, VideoItem>();
    for (const v of DEMO_VIDEOS) map.set(v.videoId, v);
    for (const v of profile.watchLater) map.set(v.videoId, v);
    for (const entry of profile.history) map.set(entry.video.videoId, entry.video);
    if (activeVideo) map.set(activeVideo.videoId, activeVideo);
    return Array.from(map.values());
  }, [profile.watchLater, profile.history, activeVideo]);

  const handleOpenVideo = (video: VideoItem, startAt?: number) => {
    const existingHistory = profile.history.find(
      (h) => h.video.videoId === video.videoId
    );
    const resumeAt =
      typeof startAt === 'number'
        ? startAt
        : existingHistory && existingHistory.progressSeconds > 3
        ? existingHistory.progressSeconds
        : 0;

    setPlayerInitialTime(resumeAt);
    setActiveVideo(video);
    setIsPlayerMinimized(false);
    triggerHaptic('light');
  };

  const handleTabSwitch = (nextTab: TabId) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    triggerHaptic('light');
  };

  const displayName =
    authUser?.displayName ||
    [telegramUser.firstName, telegramUser.lastName].filter(Boolean).join(' ');
  const userInitials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const avatarUrl = authUser?.photoURL || telegramUser.photoUrl;

  return (
    <div className="min-h-screen bg-[#07090D] flex justify-center">
      <div className="w-full max-w-[480px] min-h-screen bg-[#0B0E14] border-x border-white/[0.06] flex flex-col relative shadow-2xl">
        {/* Sticky Glassmorphic Header */}
        <header className="sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-[#0B0E14]/85 backdrop-blur-xl border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => handleTabSwitch('home')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="28" height="28" rx="8" fill="url(#cs_grad)" />
              <path d="M11.5 9.5L19 14L11.5 18.5V9.5Z" fill="white" />
              <defs>
                <linearGradient
                  id="cs_grad"
                  x1="0"
                  y1="0"
                  x2="28"
                  y2="28"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#3B82F6" />
                  <stop offset="0.55" stopColor="#06B6D4" />
                  <stop offset="1" stopColor="#8B5CF6" />
                </linearGradient>
              </defs>
            </svg>
            <span className="font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap">
              ClearStream
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleTabSwitch('settings')}
            aria-label="Открыть профиль и настройки"
            className="min-h-[44px] flex items-center gap-2 rounded-xl pl-2 pr-1 py-1 hover:bg-white/[0.05] transition-colors"
          >
            {authUser && (
              <Cloud
                className="h-3.5 w-3.5 text-cyan-400"
                aria-label="Синхронизировано с Firestore"
              />
            )}
            {profile.isPro && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300">
                <Crown className="h-3.5 w-3.5" />
                PRO
              </span>
            )}
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover border border-white/15"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 flex items-center justify-center text-[11px] font-bold text-white border border-white/15">
                {userInitials || 'TG'}
              </div>
            )}
          </button>
        </header>

        {/* Main Tab Content */}
        <main
          className={`flex-1 px-4 pt-4 ${
            activeVideo && isPlayerMinimized ? 'pb-40' : 'pb-24'
          }`}
        >
          {activeTab === 'home' && (
            <HomeTab
              videos={DEMO_VIDEOS}
              isWatchLater={isWatchLater}
              onPlayVideo={handleOpenVideo}
              onToggleWatchLater={(video) => {
                toggleWatchLater(video);
                triggerHaptic('light');
              }}
            />
          )}

          {activeTab === 'subscriptions' && (
            <SubscriptionsTab
              subscriptions={profile.subscriptions}
              allVideos={allKnownVideos}
              isWatchLater={isWatchLater}
              onPlayVideo={handleOpenVideo}
              onToggleWatchLater={(video) => {
                toggleWatchLater(video);
                triggerHaptic('light');
              }}
              onOpenCsvImport={() => setIsCsvModalOpen(true)}
            />
          )}

          {activeTab === 'library' && (
            <LibraryTab
              history={profile.history}
              watchLater={profile.watchLater}
              isWatchLater={isWatchLater}
              onPlayVideo={handleOpenVideo}
              onToggleWatchLater={(video) => {
                toggleWatchLater(video);
                triggerHaptic('light');
              }}
              onRemoveHistory={(videoId) => {
                removeHistoryItem(videoId);
                triggerHaptic('light');
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsTab
              user={telegramUser}
              profile={profile}
              authUser={authUser}
              cloudSyncStatus={cloudSyncStatus}
              authError={authError}
              onSignInWithGoogle={signInWithGoogle}
              onSignOutGoogle={signOutGoogle}
              onToggleSponsorSetting={toggleSponsorSetting}
              onOpenProModal={(plan) => setProModalPlan(plan)}
            />
          )}
        </main>

        {/* Glassmorphic Bottom Tab Bar */}
        <nav
          aria-label="Основная навигация"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-40 bg-[#0B0E14]/90 backdrop-blur-xl border-t border-white/[0.08] pb-safe"
        >
          <div className="grid grid-cols-4 h-16 items-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabSwitch(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'text-blue-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 transition-transform duration-150 ${
                      active ? 'scale-105 stroke-[2.25]' : 'stroke-[1.75]'
                    }`}
                  />
                  <span className="text-[11px] font-medium leading-none tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Custom HTML5 Video Player + Mini-Player */}
        <CustomVideoPlayer
          video={activeVideo}
          initialTime={playerInitialTime}
          isMinimized={isPlayerMinimized}
          sponsorSettings={profile.sponsorSettings}
          isSaved={activeVideo ? isWatchLater(activeVideo.videoId) : false}
          isSubscribed={activeVideo ? isSubscribed(activeVideo.channelId) : false}
          onMinimizeChange={setIsPlayerMinimized}
          onClose={() => {
            setActiveVideo(null);
            setIsPlayerMinimized(false);
          }}
          onSelectVideo={handleOpenVideo}
          onToggleSave={toggleWatchLater}
          onToggleSubscribe={toggleSubscription}
          onSkipSegment={addSavedTime}
          onProgressUpdate={updateWatchHistory}
        />

        {/* Google Takeout CSV Import Modal */}
        <CsvImportModal
          isOpen={isCsvModalOpen}
          onClose={() => setIsCsvModalOpen(false)}
          onImport={importSubscriptions}
        />

        {/* Telegram Stars PRO Checkout Modal */}
        <ProCheckoutModal
          isOpen={proModalPlan !== null}
          initialPlan={proModalPlan || 'lifetime'}
          isAlreadyPro={profile.isPro}
          onClose={() => setProModalPlan(null)}
          onConfirmPayment={(plan) => activatePro(plan)}
        />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClearStreamApp />
    </ErrorBoundary>
  );
}
