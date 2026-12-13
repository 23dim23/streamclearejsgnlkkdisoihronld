import { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Crown,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  Timer,
} from 'lucide-react';
import {
  getBackendRequestHeaders,
  getCustomBackendUrl,
  normalizeAndValidateBackendUrl,
  setCustomBackendUrl,
} from '../config/api';
import { CloudSyncStatus } from '../hooks/useUserProfile';
import {
  ProPlanId,
  SponsorBlockSettings,
  UserProfileState,
} from '../types/app';
import { TelegramUser, triggerHaptic } from '../utils/telegram';

interface SettingsTabProps {
  user: TelegramUser;
  profile: UserProfileState;
  authUser: User | null;
  cloudSyncStatus: CloudSyncStatus;
  authError: string | null;
  onSignInWithGoogle: () => void;
  onSignOutGoogle: () => void;
  onToggleSponsorSetting: (key: keyof SponsorBlockSettings) => void;
  onOpenProModal: (plan: ProPlanId) => void;
}

const SPONSOR_TOGGLES: Array<{
  key: keyof SponsorBlockSettings;
  title: string;
  subtitle: string;
  dotClass: string;
}> = [
  {
    key: 'sponsor',
    title: 'Спонсорские вставки',
    subtitle: 'Платные интеграции и рекламные блоки (sponsor)',
    dotClass: 'bg-yellow-400',
  },
  {
    key: 'selfpromo',
    title: 'Самореклама и мерч',
    subtitle: 'Промо собственных курсов, мерча и соцсетей (selfpromo)',
    dotClass: 'bg-purple-500',
  },
  {
    key: 'interaction',
    title: 'Просьбы подписаться / лайкнуть',
    subtitle: 'Напоминания о подписке, лайках и колокольчике (interaction)',
    dotClass: 'bg-cyan-400',
  },
  {
    key: 'introOutro',
    title: 'Заставки и титры',
    subtitle: 'Начальные заставки и финальные экраны (intro / outro)',
    dotClass: 'bg-sky-400',
  },
];

function formatSavedTimeLabel(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `${Math.round(totalSeconds)} сек`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins} мин ${secs} сек` : `${mins} мин`;
}

export function SettingsTab({
  user,
  profile,
  authUser,
  cloudSyncStatus,
  authError,
  onSignInWithGoogle,
  onSignOutGoogle,
  onToggleSponsorSetting,
  onOpenProModal,
}: SettingsTabProps) {
  const fullName =
    authUser?.displayName ||
    [user.firstName, user.lastName].filter(Boolean).join(' ');
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const avatarUrl = authUser?.photoURL || user.photoUrl;

  const [serverInput, setServerInput] = useState<string>(() => getCustomBackendUrl());
  const [savedServerUrl, setSavedServerUrl] = useState<string>(() => getCustomBackendUrl());
  const [serverStatus, setServerStatus] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);
  const [isCheckingServer, setIsCheckingServer] = useState(false);

  const handleSaveServerUrl = () => {
    const result = setCustomBackendUrl(serverInput);
    if (!result.ok) {
      setServerStatus({
        type: 'error',
        message: result.error || 'Некорректный адрес сервера',
      });
      return;
    }
    setSavedServerUrl(result.value);
    setServerInput(result.value);
    setServerStatus({
      type: 'ok',
      message: result.value
        ? 'Адрес сервера сохранён. Можно тестировать видео через ПК.'
        : 'Сервер отключён. Включён стандартный режим без ПК.',
    });
    triggerHaptic('light');
  };

  const handleCheckServer = async () => {
    const candidate = normalizeAndValidateBackendUrl(serverInput || savedServerUrl);
    if (!candidate) {
      setServerStatus({
        type: 'error',
        message:
          'Введите корректный HTTPS-адрес (например, https://....trycloudflare.com)',
      });
      return;
    }

    setIsCheckingServer(true);
    setServerStatus(null);
    triggerHaptic('light');
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${candidate}/health`, {
        signal: controller.signal,
        headers: getBackendRequestHeaders(candidate),
      });
      window.clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { status?: string; cookies?: string };
      if (data.status !== 'ok') {
        throw new Error('Неожиданный ответ сервера');
      }
      setCustomBackendUrl(candidate);
      setSavedServerUrl(candidate);
      setServerInput(candidate);
      setServerStatus({
        type: 'ok',
        message:
          data.cookies === 'detected'
            ? 'Сервер подключён и готов к работе (cookies.txt найден).'
            : 'Сервер подключён и готов к работе.',
      });
    } catch {
      setServerStatus({
        type: 'error',
        message:
          'Сервер не отвечает. Убедитесь, что на ПК запущены main.py и cloudflared.',
      });
    } finally {
      setIsCheckingServer(false);
    }
  };

  const handleResetServer = () => {
    setCustomBackendUrl('');
    setSavedServerUrl('');
    setServerInput('');
    setServerStatus({
      type: 'ok',
      message: 'Адрес сброшен. Используется стандартный режим без ПК.',
    });
    triggerHaptic('light');
  };

  return (
    <div className="space-y-5">
      {/* User Profile Card */}
      <section className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={fullName}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full object-cover border border-white/10 shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 flex items-center justify-center text-sm font-bold text-white shrink-0">
                {initials || 'TG'}
              </div>
            )}

            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-100 truncate">
                {fullName}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {authUser?.email
                  ? authUser.email
                  : user.username
                  ? `@${user.username}`
                  : `ID ${user.id}`}{' '}
                · {user.isTelegramEnvironment ? 'Telegram WebApp' : 'Браузерный режим'}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-xl px-2.5 py-1 text-xs font-bold tracking-wide flex items-center gap-1 ${
              profile.isPro
                ? 'bg-gradient-to-r from-blue-500/20 to-violet-500/20 border border-violet-400/40 text-violet-200'
                : 'bg-white/[0.06] border border-white/[0.08] text-slate-300'
            }`}
          >
            {profile.isPro && <Crown className="h-3.5 w-3.5 text-amber-300" />}
            <span>{profile.isPro ? 'PRO' : 'Free'}</span>
          </span>
        </div>

        <div className="mt-4 rounded-xl bg-[#0B0E14]/80 border border-white/[0.05] px-3.5 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Timer className="h-4.5 w-4.5 text-cyan-400 shrink-0" />
            <span className="text-xs text-slate-300">
              Сэкономлено времени на рекламе
            </span>
          </div>
          <span className="font-mono text-sm font-bold text-cyan-300 tabular-nums shrink-0">
            {formatSavedTimeLabel(profile.savedSeconds)}
          </span>
        </div>
      </section>

      {/* Google Cloud Firestore Sync */}
      <section className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {cloudSyncStatus === 'syncing' ? (
              <Loader2 className="h-4.5 w-4.5 text-blue-400 animate-spin shrink-0" />
            ) : authUser ? (
              <Cloud className="h-4.5 w-4.5 text-cyan-400 shrink-0" />
            ) : (
              <CloudOff className="h-4.5 w-4.5 text-slate-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100">
                База данных Firestore
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {cloudSyncStatus === 'syncing'
                  ? 'Синхронизация с Google Cloud...'
                  : authUser
                  ? `Синхронизировано · ${authUser.email || 'Google Аккаунт'}`
                  : 'Сейчас сохраняется локально (войдите для облачного бэкапа)'}
              </p>
            </div>
          </div>

          {authUser ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onSignOutGoogle();
              }}
              className="min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Выйти</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onSignInWithGoogle();
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Войти (Google)</span>
            </button>
          )}
        </div>

        {authError && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
            {authError}
          </p>
        )}
      </section>

      {/* SponsorBlock Settings */}
      <section className="rounded-2xl bg-[#151A24] border border-white/[0.06] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-white/[0.06] flex items-center gap-2">
          <ShieldCheck className="h-4.5 w-4.5 text-blue-400" />
          <h3 className="text-sm font-bold text-slate-100">
            Настройки SponsorBlock
          </h3>
        </div>

        <div className="divide-y divide-white/[0.05]">
          {SPONSOR_TOGGLES.map((item) => {
            const enabled = profile.sponsorSettings[item.key];
            return (
              <div
                key={item.key}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${item.dotClass}`}
                    />
                    <span className="text-sm font-medium text-slate-100">
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400 pl-4">
                    {item.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.title}
                  onClick={() => {
                    onToggleSponsorSetting(item.key);
                    triggerHaptic('light');
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 ${
                    enabled ? 'bg-blue-600' : 'bg-white/[0.12]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* PC / VPS yt-dlp Streaming Backend */}
      <section className="rounded-2xl bg-[#151A24] border border-white/[0.06] p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Server
              className={`h-4.5 w-4.5 shrink-0 ${
                savedServerUrl ? 'text-cyan-400' : 'text-slate-400'
              }`}
            />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100">
                Сервер видеопотоков (yt-dlp)
              </h3>
              <p className="text-xs text-slate-400">
                {savedServerUrl
                  ? 'Подключён внешний сервер для прямых MP4-потоков и PiP'
                  : 'Для теста с ПК вставьте HTTPS-ссылку от cloudflared'}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
              savedServerUrl
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/30'
                : 'bg-white/[0.06] text-slate-400 border border-white/[0.08]'
            }`}
          >
            {savedServerUrl ? 'Активен' : 'Выкл'}
          </span>
        </div>

        <input
          type="url"
          value={serverInput}
          onChange={(e) => {
            setServerInput(e.target.value);
            if (serverStatus) setServerStatus(null);
          }}
          placeholder="https://....trycloudflare.com"
          aria-label="HTTPS-адрес тестового сервера yt-dlp"
          className="w-full rounded-xl bg-[#0B0E14] border border-white/[0.08] focus:border-blue-500/60 px-3 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveServerUrl}
            className="flex-1 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
          >
            Сохранить
          </button>
          <button
            type="button"
            onClick={handleCheckServer}
            disabled={isCheckingServer}
            className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-50 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            {isCheckingServer && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Проверить</span>
          </button>
          {savedServerUrl && (
            <button
              type="button"
              onClick={handleResetServer}
              aria-label="Сбросить адрес сервера"
              title="Сбросить"
              className="min-h-[40px] px-3 rounded-xl bg-white/[0.05] hover:bg-rose-500/15 text-slate-300 hover:text-rose-300 flex items-center justify-center transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {serverStatus && (
          <div
            className={`rounded-xl px-3 py-2 text-xs flex items-start gap-2 border ${
              serverStatus.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
          >
            {serverStatus.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{serverStatus.message}</span>
          </div>
        )}
      </section>

      {/* Monetization Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#162038] via-[#171A2F] to-[#1D1533] border border-blue-400/25 p-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{profile.isPro ? 'Активная подписка' : 'Премиум-доступ'}</span>
            </div>
            <h3 className="mt-1 text-base font-bold text-white">
              PRO-доступ без ограничений
            </h3>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              Потоки до 1080p/4K, приоритетный парсинг SponsorBlock и синхронизация подписок.
            </p>
          </div>
          <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center text-amber-300 shrink-0">
            <Crown className="h-5 w-5" />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenProModal('monthly');
            }}
            className="rounded-xl bg-[#0B0E14]/70 hover:bg-[#0B0E14] border border-white/10 p-3 text-left transition-colors"
          >
            <p className="text-xs font-semibold text-slate-200">1 месяц</p>
            <p className="mt-1 font-mono text-sm font-bold text-amber-300 flex items-center gap-1 tabular-nums">
              <Star className="h-3.5 w-3.5 fill-current" />
              100 Stars
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">199 ₽</p>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenProModal('lifetime');
            }}
            className="rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-400/40 p-3 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-white">Навсегда</p>
              <span className="text-[10px] font-semibold text-cyan-300">Хит</span>
            </div>
            <p className="mt-1 font-mono text-sm font-bold text-amber-300 flex items-center gap-1 tabular-nums">
              <Star className="h-3.5 w-3.5 fill-current" />
              990 Stars
            </p>
            <p className="text-[11px] text-slate-300 tabular-nums">1490 ₽</p>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onOpenProModal('lifetime');
          }}
          className="mt-3.5 w-full min-h-[46px] rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:brightness-110 active:scale-[0.99] text-white text-xs font-bold flex items-center justify-center gap-2 transition-all"
        >
          <Star className="h-4 w-4 fill-current text-amber-300" />
          <span>
            {profile.isPro
              ? 'Подписка PRO активна · Продлить'
              : 'Оформить PRO через Telegram Stars'}
          </span>
        </button>
      </section>
    </div>
  );
}
