import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ChannelSubscription,
  ProPlanId,
  SponsorBlockSettings,
  UserProfileState,
  VideoCategory,
  VideoItem,
  WatchHistoryEntry,
} from '../types/app';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'item_default';
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const s = (val ?? fallback).trim();
  return s.slice(0, max);
}

function getChannelAvatar(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'YT';
}

export async function loadOrCreateCloudProfile(
  uid: string,
  displayName: string,
  telegramId: number,
  localFallback: UserProfileState
): Promise<UserProfileState> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let mergedProfile: UserProfileState = { ...localFallback };

  try {
    const snap = await getDoc(userRef);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName: clampStr(displayName, 120, 'Пользователь'),
        telegramId: Number.isFinite(telegramId) && telegramId >= 0 ? telegramId : 0,
        isPro: Boolean(localFallback.isPro),
        proPlan: localFallback.proPlan || 'none',
        proActivatedAt: clampStr(localFallback.proActivatedAt || '', 64),
        savedSeconds: Math.max(0, Math.round(localFallback.savedSeconds)),
        skippedCount: Math.max(0, Math.round(localFallback.skippedCount)),
        sponsorSettings: {
          sponsor: Boolean(localFallback.sponsorSettings.sponsor),
          selfpromo: Boolean(localFallback.sponsorSettings.selfpromo),
          interaction: Boolean(localFallback.sponsorSettings.interaction),
          introOutro: Boolean(localFallback.sponsorSettings.introOutro),
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed initial local subscriptions/watchLater to Firestore in a bounded batch
      const batch = writeBatch(db);
      for (const sub of localFallback.subscriptions.slice(0, 20)) {
        const cid = sanitizeId(sub.channelId);
        batch.set(doc(db, 'users', uid, 'subscriptions', cid), {
          ownerUid: uid,
          channelId: cid,
          title: clampStr(sub.title, 160, 'Канал'),
          url: clampStr(sub.url, 512, `https://www.youtube.com/channel/${cid}`),
          accent: clampStr(sub.accent, 16, '#3B82F6'),
          importedAt: clampStr(sub.importedAt, 64, new Date().toISOString()),
          createdAt: serverTimestamp(),
        });
      }
      for (const video of localFallback.watchLater.slice(0, 20)) {
        const vid = sanitizeId(video.videoId);
        batch.set(doc(db, 'users', uid, 'watchLater', vid), {
          ownerUid: uid,
          videoId: vid,
          title: clampStr(video.title, 240, 'Видео'),
          channelId: clampStr(video.channelId, 128, 'UC_unknown'),
          channelName: clampStr(video.channelName, 160, 'Канал'),
          views: clampStr(video.views, 80, ''),
          publishedAt: clampStr(video.publishedAt, 80, ''),
          duration: Math.max(0, Math.round(video.duration || 0)),
          thumbnail: clampStr(video.thumbnail, 512, ''),
          streamUrl: clampStr(video.streamUrl, 1024, 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'),
          category: clampStr(video.category, 40, 'Технологии'),
          savedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return mergedProfile;
    }

    const data = snap.data();
    mergedProfile = {
      ...localFallback,
      isPro: Boolean(data.isPro),
      proPlan: data.proPlan === 'monthly' || data.proPlan === 'lifetime' ? (data.proPlan as ProPlanId) : null,
      proActivatedAt: data.proActivatedAt || null,
      savedSeconds: Number(data.savedSeconds) || 0,
      skippedCount: Number(data.skippedCount) || 0,
      sponsorSettings: {
        sponsor: Boolean(data.sponsorSettings?.sponsor ?? true),
        selfpromo: Boolean(data.sponsorSettings?.selfpromo ?? true),
        interaction: Boolean(data.sponsorSettings?.interaction ?? true),
        introOutro: Boolean(data.sponsorSettings?.introOutro ?? false),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  // Load subcollections in parallel with bounded limit(50)
  try {
    const subsQ = query(
      collection(db, 'users', uid, 'subscriptions'),
      where('ownerUid', '==', uid),
      limit(50)
    );
    const wlQ = query(
      collection(db, 'users', uid, 'watchLater'),
      where('ownerUid', '==', uid),
      orderBy('savedAt', 'desc'),
      limit(50)
    );
    const histQ = query(
      collection(db, 'users', uid, 'history'),
      where('ownerUid', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );

    const [subsSnap, wlSnap, histSnap] = await Promise.all([
      getDocs(subsQ),
      getDocs(wlQ),
      getDocs(histQ),
    ]);

    const subscriptions: ChannelSubscription[] = subsSnap.docs.map((d) => {
      const s = d.data();
      return {
        channelId: s.channelId,
        title: s.title,
        url: s.url,
        accent: s.accent || '#3B82F6',
        importedAt: s.importedAt || '',
      };
    });

    const watchLater: VideoItem[] = wlSnap.docs.map((d) => {
      const v = d.data();
      return {
        videoId: v.videoId,
        title: v.title,
        channelId: v.channelId,
        channelName: v.channelName,
        channelAvatar: getChannelAvatar(v.channelName),
        channelAccent: '#3B82F6',
        views: v.views || '',
        publishedAt: v.publishedAt || '',
        duration: Number(v.duration) || 0,
        thumbnail: v.thumbnail || '',
        streamUrl: v.streamUrl,
        category: (v.category || 'Технологии') as Exclude<VideoCategory, 'Все'>,
        description: '',
      };
    });

    const history: WatchHistoryEntry[] = histSnap.docs.map((d) => {
      const h = d.data();
      return {
        video: {
          videoId: h.videoId,
          title: h.title,
          channelId: h.channelId,
          channelName: h.channelName,
          channelAvatar: getChannelAvatar(h.channelName),
          channelAccent: '#06B6D4',
          views: h.views || '',
          publishedAt: h.publishedAt || '',
          duration: Number(h.duration) || 0,
          thumbnail: h.thumbnail || '',
          streamUrl: h.streamUrl,
          category: (h.category || 'Технологии') as Exclude<VideoCategory, 'Все'>,
          description: '',
        },
        progressSeconds: Number(h.progressSeconds) || 0,
        duration: Number(h.duration) || 0,
        updatedAt: h.updatedAt?.toMillis ? h.updatedAt.toMillis() : Date.now(),
      };
    });

    return {
      ...mergedProfile,
      subscriptions,
      watchLater,
      history,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

export async function syncCloudProfileFields(
  uid: string,
  fullState: UserProfileState,
  displayName: string,
  telegramId: number
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampStr(displayName, 120, 'Пользователь'),
      telegramId: Number.isFinite(telegramId) && telegramId >= 0 ? telegramId : 0,
      isPro: Boolean(fullState.isPro),
      proPlan: fullState.proPlan || 'none',
      proActivatedAt: clampStr(fullState.proActivatedAt || '', 64),
      savedSeconds: Math.max(0, Math.round(fullState.savedSeconds)),
      skippedCount: Math.max(0, Math.round(fullState.skippedCount)),
      sponsorSettings: {
        sponsor: Boolean(fullState.sponsorSettings.sponsor),
        selfpromo: Boolean(fullState.sponsorSettings.selfpromo),
        interaction: Boolean(fullState.sponsorSettings.interaction),
        introOutro: Boolean(fullState.sponsorSettings.introOutro),
      } as SponsorBlockSettings,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertCloudSubscription(
  uid: string,
  sub: ChannelSubscription
): Promise<void> {
  const cid = sanitizeId(sub.channelId);
  const path = `users/${uid}/subscriptions/${cid}`;
  try {
    await setDoc(doc(db, 'users', uid, 'subscriptions', cid), {
      ownerUid: uid,
      channelId: cid,
      title: clampStr(sub.title, 160, 'Канал'),
      url: clampStr(sub.url, 512, `https://www.youtube.com/channel/${cid}`),
      accent: clampStr(sub.accent, 16, '#3B82F6'),
      importedAt: clampStr(sub.importedAt, 64, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function batchAddCloudSubscriptions(
  uid: string,
  subs: ChannelSubscription[]
): Promise<void> {
  if (subs.length === 0) return;
  const path = `users/${uid}/subscriptions`;
  try {
    const chunk = subs.slice(0, 50);
    const batch = writeBatch(db);
    for (const sub of chunk) {
      const cid = sanitizeId(sub.channelId);
      batch.set(doc(db, 'users', uid, 'subscriptions', cid), {
        ownerUid: uid,
        channelId: cid,
        title: clampStr(sub.title, 160, 'Канал'),
        url: clampStr(sub.url, 512, `https://www.youtube.com/channel/${cid}`),
        accent: clampStr(sub.accent, 16, '#3B82F6'),
        importedAt: clampStr(sub.importedAt, 64, new Date().toISOString()),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudSubscription(
  uid: string,
  channelId: string
): Promise<void> {
  const cid = sanitizeId(channelId);
  const path = `users/${uid}/subscriptions/${cid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'subscriptions', cid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleCloudWatchLater(
  uid: string,
  video: VideoItem,
  shouldSave: boolean
): Promise<void> {
  const vid = sanitizeId(video.videoId);
  const path = `users/${uid}/watchLater/${vid}`;
  try {
    const ref = doc(db, 'users', uid, 'watchLater', vid);
    if (shouldSave) {
      await setDoc(ref, {
        ownerUid: uid,
        videoId: vid,
        title: clampStr(video.title, 240, 'Видео'),
        channelId: clampStr(video.channelId, 128, 'UC_unknown'),
        channelName: clampStr(video.channelName, 160, 'Канал'),
        views: clampStr(video.views, 80, ''),
        publishedAt: clampStr(video.publishedAt, 80, ''),
        duration: Math.max(0, Math.round(video.duration || 0)),
        thumbnail: clampStr(video.thumbnail, 512, ''),
        streamUrl: clampStr(video.streamUrl, 1024, 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'),
        category: clampStr(video.category, 40, 'Технологии'),
        savedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertCloudHistory(
  uid: string,
  video: VideoItem,
  progressSeconds: number,
  duration: number
): Promise<void> {
  const vid = sanitizeId(video.videoId);
  const path = `users/${uid}/history/${vid}`;
  const ref = doc(db, 'users', uid, 'history', vid);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        progressSeconds: Math.max(0, Math.round(progressSeconds)),
        duration: Math.max(1, Math.round(duration || video.duration || 1)),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerUid: uid,
        videoId: vid,
        title: clampStr(video.title, 240, 'Видео'),
        channelId: clampStr(video.channelId, 128, 'UC_unknown'),
        channelName: clampStr(video.channelName, 160, 'Канал'),
        views: clampStr(video.views, 80, ''),
        publishedAt: clampStr(video.publishedAt, 80, ''),
        duration: Math.max(1, Math.round(duration || video.duration || 1)),
        thumbnail: clampStr(video.thumbnail, 512, ''),
        streamUrl: clampStr(video.streamUrl, 1024, 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'),
        category: clampStr(video.category, 40, 'Технологии'),
        progressSeconds: Math.max(0, Math.round(progressSeconds)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudHistoryItem(
  uid: string,
  videoId: string
): Promise<void> {
  const vid = sanitizeId(videoId);
  const path = `users/${uid}/history/${vid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'history', vid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
