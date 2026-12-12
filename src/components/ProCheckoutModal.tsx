import { useEffect, useState } from 'react';
import { Check, Crown, ShieldCheck, Sparkles, Star, X } from 'lucide-react';
import { ProPlanId } from '../types/app';
import { triggerHaptic } from '../utils/telegram';

interface ProCheckoutModalProps {
  isOpen: boolean;
  initialPlan: ProPlanId;
  isAlreadyPro: boolean;
  onClose: () => void;
  onConfirmPayment: (plan: ProPlanId) => void;
}

const PLANS: Record<
  ProPlanId,
  { title: string; stars: number; rub: string; periodLabel: string }
> = {
  monthly: {
    title: 'ClearStream PRO — 1 месяц',
    stars: 100,
    rub: '199 ₽',
    periodLabel: '30 дней доступа',
  },
  lifetime: {
    title: 'ClearStream PRO — Навсегда',
    stars: 990,
    rub: '1490 ₽',
    periodLabel: 'Разовый платеж без продлений',
  },
};

export function ProCheckoutModal({
  isOpen,
  initialPlan,
  isAlreadyPro,
  onClose,
  onConfirmPayment,
}: ProCheckoutModalProps) {
  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>(initialPlan);
  const [isProcessing, setIsProcessing] = useState(false);
  const [paid, setPaid] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedPlan(initialPlan);
      setPaid(false);
      setIsProcessing(false);
    }
  }, [isOpen, initialPlan]);

  if (!isOpen) return null;

  const activePlan = PLANS[selectedPlan];

  const handlePay = () => {
    setIsProcessing(true);
    triggerHaptic('medium');
    window.setTimeout(() => {
      setIsProcessing(false);
      setPaid(true);
      onConfirmPayment(selectedPlan);
      triggerHaptic('heavy');
      window.setTimeout(() => {
        setPaid(false);
        onClose();
      }, 1100);
    }, 650);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-modal-title"
    >
      <div className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-[#151A24] border border-white/[0.08] p-5 pb-7 shadow-2xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500/25 to-violet-500/25 border border-violet-400/30 flex items-center justify-center text-violet-300">
              <Crown className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 id="pro-modal-title" className="text-base font-bold text-slate-100">
                Инвойс Telegram Stars
              </h2>
              <p className="text-[11px] text-slate-400">
                Мгновенная активация PRO-доступа
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть оплату"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {(['monthly', 'lifetime'] as ProPlanId[]).map((planKey) => {
            const plan = PLANS[planKey];
            const active = selectedPlan === planKey;
            return (
              <button
                key={planKey}
                type="button"
                onClick={() => {
                  setSelectedPlan(planKey);
                  triggerHaptic('light');
                }}
                className={`rounded-2xl p-3 text-left border transition-colors ${
                  active
                    ? 'bg-blue-500/12 border-blue-400/50 text-white'
                    : 'bg-[#0B0E14]/70 border-white/[0.06] text-slate-300 hover:border-white/[0.15]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {planKey === 'monthly' ? '1 месяц' : 'Навсегда'}
                  </span>
                  {planKey === 'lifetime' && (
                    <span className="text-[10px] font-semibold text-cyan-300">
                      Выгодно
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1 font-mono text-sm font-bold text-amber-300 tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-current" />
                  <span>{plan.stars}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  или {plan.rub}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-2xl bg-[#0B0E14]/75 border border-white/[0.06] p-3.5 space-y-2 text-xs text-slate-300">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Товар</span>
            <span className="font-medium text-slate-100">{activePlan.title}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Срок</span>
            <span>{activePlan.periodLabel}</span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
            <span className="text-slate-400">К оплате</span>
            <span className="font-mono font-bold text-amber-300 flex items-center gap-1 tabular-nums">
              <Star className="h-3.5 w-3.5 fill-current" />
              {activePlan.stars} Telegram Stars
            </span>
          </div>
        </div>

        <ul className="mt-3.5 space-y-1.5 text-xs text-slate-300">
          <li className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400 shrink-0" />
            <span>Безлимитный запуск любых YouTube-ссылок без рекламы</span>
          </li>
          <li className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-400 shrink-0" />
            <span>Приоритетное кеширование сегментов SponsorBlock и 1080p</span>
          </li>
        </ul>

        <button
          type="button"
          disabled={isProcessing || paid}
          onClick={handlePay}
          className="mt-5 w-full min-h-[48px] rounded-xl bg-gradient-to-r from-blue-600 via-blue-500 to-violet-600 hover:brightness-110 active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-75"
        >
          {paid ? (
            <>
              <Check className="h-4.5 w-4.5" />
              <span>PRO-статус активирован!</span>
            </>
          ) : isProcessing ? (
            <span>Подтверждение инвойса Telegram Stars...</span>
          ) : isAlreadyPro ? (
            <>
              <Star className="h-4 w-4 fill-current text-amber-300" />
              <span>Продлить за {activePlan.stars} Stars</span>
            </>
          ) : (
            <>
              <Star className="h-4 w-4 fill-current text-amber-300" />
              <span>Оплатить {activePlan.stars} Stars ({activePlan.rub})</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
