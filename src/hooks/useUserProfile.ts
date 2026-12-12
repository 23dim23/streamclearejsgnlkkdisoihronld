import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { DEFAULT_SUBSCRIPTIONS } from '../data/mockVideos';
import { auth, googleProvider } from '../lib/firebase';
import {
  batchAddCloudSubscriptions,
  deleteCloudHistoryItem,
  deleteCloudSubscription,
  loadOrCreateCloudProfile,
  syncCloudProfileFields,
  toggleCloudWatchLater,
  upsertCloudHistory,
  upsertCloudSubscription,
} from '../services/firestoreProfileService';
import {
  ChannelSubscription,
  ProPlanId,
  SponsorBlockSettings,
  UserProfileState,
  VideoItem,
} from '../types/app';
import { getTelegramUser } from '../utils/telegram';

const STORAGE_KEY = 'clearstream_profile_v1';

const DEFAULT_STATE: UserProfileState = {
  isPro: false,
  proPlan: null,
  proActivatedAt: null,
  savedSeconds: 0,
  skippedCount: 0,
  sponsorSettings: {
    sponsor: true,
    selfpromo: true,
    interaction: true,
    introOutro: false,
  },
  subscriptions: DEFAULT_SUBSCRIPTIONS,
  watchLater: [],
  history: [],
};

function loadInitialState(): UserProfileState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<UserProfileState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      sponsorSettings: {
        ...DEFAULT_STATE.sponsorSettings,
        ...(parsed.sponsorSettings || {}),
      },
      subscriptions: Array.isArray(parsed.subscriptions)
        ? parsed.subscriptions
        : DEFAULT_SUBSCRIPTIONS,
      watchLater: Array.isArray(parsed.watchLater) ? parsed.watchLater : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export type CloudSyncStatus = 'local' | 'syncing' | 'synced' | 'error';

export function useUserProfile() {
  const [profile, setProfile] = useState<UserProfileState>(loadInitialState);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('local');
  const [authError, setAuthError] = useState<string | null>(null);

  const profileRef = useRef<UserProfileState>(profile);
  profileRef.current = profile;

  const tgUserRef = useRef(getTelegramUser());

  // Always mirror state into localStorage as fast offline cache
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage quota errors
    }
  }, [profile]);

  // Listen for Firebase Google Auth and load Firestore profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);

      if (!user) {
        setCloudSyncStatus('local');
        return;
      }

      setCloudSyncStatus('syncing');
      setAuthError(null);
      try {
        const tg = tgUserRef.current;
        const displayName =
          user.displayName ||
          [tg.firstName, tg.lastName].filter(Boolean).join(' ') ||
          'Пользователь';

        const cloudState = await loadOrCreateCloudProfile(
          user.uid,
          displayName,
          tg.id,
          profileRef.current
        );
        setProfile(cloudState);
        setCloudSyncStatus('synced');
      } catch (err) {
        setCloudSyncStatus('error');
        setAuthError(
          err instanceof Error ? err.message : 'Ошибка синхронизации с Firestore'
        );
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Не удалось выполнить вход через Google';
      setAuthError(
        msg.includes('popup')
          ? 'Всплывающее окно входа заблокировано браузером или WebView. Разрешите всплывающие окна или откройте приложение в системном браузере.'
          : msg
      );
    }
  }, []);

  const signOutGoogle = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const syncProfileDoc = useCallback((nextState: UserProfileState) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const tg = tgUserRef.current;
    const displayName =
      auth.currentUser?.displayName ||
      [tg.firstName, tg.lastName].filter(Boolean).join(' ') ||
      'Пользователь';
    void syncCloudProfileFields(uid, nextState, displayName, tg.id).catch(() => {
      setCloudSyncStatus('error');
    });
  }, []);

  const toggleSponsorSetting = useCallback(
    (key: keyof SponsorBlockSettings) => {
      setProfile((prev) => {
        const next: UserProfileState = {
          ...prev,
          sponsorSettings: {
            ...prev.sponsorSettings,
            [key]: !prev.sponsorSettings[key],
          },
        };
        syncProfileDoc(next);
        return next;
      });
    },
    [syncProfileDoc]
  );

  const addSavedTime = useCallback(
    (seconds: number) => {
      const valid = Math.max(0, Math.round(seconds));
      if (valid === 0) return;
      setProfile((prev) => {
        const next: UserProfileState = {
          ...prev,
          savedSeconds: prev.savedSeconds + valid,
          skippedCount: prev.skippedCount + 1,
        };
        syncProfileDoc(next);
        return next;
      });
    },
    [syncProfileDoc]
  );

  const toggleWatchLater = useCallback((video: VideoItem) => {
    const exists = profileRef.current.watchLater.some(
      (item) => item.videoId === video.videoId
    );
    setProfile((prev) => {
      const has = prev.watchLater.some((item) => item.videoId === video.videoId);
      const nextWatchLater = has
        ? prev.watchLater.filter((item) => item.videoId !== video.videoId)
        : [video, ...prev.watchLater];
      return {
        ...prev,
        watchLater: nextWatchLater,
      };
    });

    const uid = auth.currentUser?.uid;
    if (uid) {
      void toggleCloudWatchLater(uid, video, !exists).catch(() => {
        setCloudSyncStatus('error');
      });
    }
  }, []);

  const isWatchLater = useCallback(
    (videoId: string) => profile.watchLater.some((item) => item.videoId === videoId),
    [profile.watchLater]
  );

  const updateWatchHistory = useCallback(
    (video: VideoItem, progressSeconds: number, duration: number) => {
      const safeDuration = Math.max(1, Math.round(duration || video.duration));
      const safeProgress = Math.max(0, Math.min(safeDuration, Math.round(progressSeconds)));

      setProfile((prev) => {
        const filtered = prev.history.filter(
          (entry) => entry.video.videoId !== video.videoId
        );
        return {
          ...prev,
          history: [
            {
              video,
              progressSeconds: safeProgress,
              duration: safeDuration,
              updatedAt: Date.now(),
            },
            ...filtered,
          ].slice(0, 30),
        };
      });

      const uid = auth.currentUser?.uid;
      if (uid) {
        void upsertCloudHistory(uid, video, safeProgress, safeDuration).catch(() => {
          setCloudSyncStatus('error');
        });
      }
    },
    []
  );

  const removeHistoryItem = useCallback((videoId: string) => {
    setProfile((prev) => ({
      ...prev,
      history: prev.history.filter((entry) => entry.video.videoId !== videoId),
    }));

    const uid = auth.currentUser?.uid;
    if (uid) {
      void deleteCloudHistoryItem(uid, videoId).catch(() => {
        setCloudSyncStatus('error');
      });
    }
  }, []);

  const toggleSubscription = useCallback((video: VideoItem) => {
    const exists = profileRef.current.subscriptions.some(
      (sub) => sub.channelId === video.channelId
    );
    const nextSub: ChannelSubscription = {
      channelId: video.channelId,
      title: video.channelName,
      url: `https://www.youtube.com/channel/${video.channelId}`,
      accent: video.channelAccent || '#3B82F6',
      importedAt: new Date().toISOString(),
    };

    setProfile((prev) => {
      const has = prev.subscriptions.some(
        (sub) => sub.channelId === video.channelId
      );
      if (has) {
        return {
          ...prev,
          subscriptions: prev.subscriptions.filter(
            (sub) => sub.channelId !== video.channelId
          ),
        };
      }
      return {
        ...prev,
        subscriptions: [nextSub, ...prev.subscriptions],
      };
    });

    const uid = auth.currentUser?.uid;
    if (uid) {
      if (exists) {
        void deleteCloudSubscription(uid, video.channelId).catch(() => {
          setCloudSyncStatus('error');
        });
      } else {
        void upsertCloudSubscription(uid, nextSub).catch(() => {
          setCloudSyncStatus('error');
        });
      }
    }
  }, []);

  const isSubscribed = useCallback(
    (channelId: string) =>
      profile.subscriptions.some((sub) => sub.channelId === channelId),
    [profile.subscriptions]
  );

  const importSubscriptions = useCallback(
    (incoming: ChannelSubscription[]): number => {
      const existingIds = new Set(
        profileRef.current.subscriptions.map((s) => s.channelId)
      );
      const uniqueNew = incoming.filter((ch) => !existingIds.has(ch.channelId));

      if (uniqueNew.length > 0) {
        setProfile((prev) => {
          const prevIds = new Set(prev.subscriptions.map((s) => s.channelId));
          const toAdd = uniqueNew.filter((ch) => !prevIds.has(ch.channelId));
          if (toAdd.length === 0) return prev;
          return {
            ...prev,
            subscriptions: [...toAdd, ...prev.subscriptions],
          };
        });

        const uid = auth.currentUser?.uid;
        if (uid) {
          void batchAddCloudSubscriptions(uid, uniqueNew).catch(() => {
            setCloudSyncStatus('error');
          });
        }
      }

      return uniqueNew.length;
    },
    []
  );

  const activatePro = useCallback(
    (plan: ProPlanId) => {
      setProfile((prev) => {
        const next: UserProfileState = {
          ...prev,
          isPro: true,
          proPlan: plan,
          proActivatedAt: new Date().toISOString(),
        };
        syncProfileDoc(next);
        return next;
      });
    },
    [syncProfileDoc]
  );

  return {
    profile,
    authUser,
    authReady,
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
  };
}
