export interface TelegramUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
  isTelegramEnvironment: boolean;
}

interface TelegramWebAppInstance {
  initDataUnsafe?: {
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
  };
  colorScheme?: 'light' | 'dark';
  isFullscreen?: boolean;
  themeParams?: {
    bg_color?: string;
    secondary_bg_color?: string;
    text_color?: string;
    accent_text_color?: string;
  };
  ready?: () => void;
  expand?: () => void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  lockOrientation?: () => void;
  unlockOrientation?: () => void;
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

export function initTelegramWebApp(): { colorScheme: 'light' | 'dark' } {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    try {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.('#0B0E14');
      tg.setBackgroundColor?.('#0B0E14');
      return { colorScheme: tg.colorScheme ?? 'dark' };
    } catch {
      return { colorScheme: 'dark' };
    }
  }
  return { colorScheme: 'dark' };
}

export function requestTelegramFullscreen(enter: boolean): boolean {
  const tg = window.Telegram?.WebApp;
  if (!tg) return false;
  try {
    if (enter) {
      tg.expand?.();
      if (typeof tg.requestFullscreen === 'function') {
        tg.requestFullscreen();
        return true;
      }
    } else if (typeof tg.exitFullscreen === 'function') {
      tg.exitFullscreen();
      return true;
    }
  } catch {
    // Ignore if Telegram client version < 8.0
  }
  return false;
}

export function openInExternalBrowser(url: string): boolean {
  const tg = window.Telegram?.WebApp;
  if (tg && typeof tg.openLink === 'function') {
    try {
      tg.openLink(url);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getTelegramUser(): TelegramUser {
  const raw = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (raw) {
    return {
      id: raw.id,
      firstName: raw.first_name,
      lastName: raw.last_name,
      username: raw.username,
      photoUrl: raw.photo_url,
      isTelegramEnvironment: true,
    };
  }

  return {
    id: 40928174,
    firstName: 'Алексей',
    lastName: 'Волков',
    username: 'alex_volkov',
    isTelegramEnvironment: false,
  };
}

export function triggerHaptic(
  style: 'light' | 'medium' | 'heavy' | 'soft' = 'light'
): void {
  const haptic = window.Telegram?.WebApp?.HapticFeedback;
  if (haptic) {
    try {
      haptic.impactOccurred(style);
      return;
    } catch {
      // ignore if unsupported in current WebView version
    }
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(style === 'heavy' ? 18 : 8);
    } catch {
      // ignore
    }
  }
}
