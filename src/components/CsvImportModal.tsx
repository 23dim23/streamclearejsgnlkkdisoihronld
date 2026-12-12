import React, { useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import { ChannelSubscription } from '../types/app';
import { parseYouTubeSubscriptionsCsv } from '../utils/csvParser';
import { triggerHaptic } from '../utils/telegram';

interface CsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (channels: ChannelSubscription[]) => number;
}

const SAMPLE_TAKEOUT_CSV = `Channel Id,Channel Url,Channel Title
UC_veritasium_ru,http://www.youtube.com/channel/UC_veritasium_ru,Veritasium на русском
UC_fireship_dev,http://www.youtube.com/channel/UC_fireship_dev,Fireship
UC_kuplinov_tech,http://www.youtube.com/channel/UC_kuplinov_tech,Rozetked
UC_marduk_crypto,http://www.youtube.com/channel/UC_marduk_crypto,Цифровой Век`;

export function CsvImportModal({ isOpen, onClose, onImport }: CsvImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  if (!isOpen) return null;

  const processCsvContent = (text: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const parsed = parseYouTubeSubscriptionsCsv(text);
      const addedCount = onImport(parsed);
      triggerHaptic('medium');
      if (addedCount > 0) {
        setSuccessMsg(
          `Импортировано каналов: ${addedCount} (всего в файле ${parsed.length}).`
        );
      } else {
        setSuccessMsg(
          `Найдено ${parsed.length} каналов — все они уже есть в ваших подписках.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка чтения CSV-файла');
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      processCsvContent(String(reader.result || ''));
    };
    reader.onerror = () => {
      setError('Не удалось прочитать файл с устройства.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-modal-title"
    >
      <div className="w-full max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-[#151A24] border border-white/[0.08] p-5 pb-7 shadow-2xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center text-blue-400">
              <FileSpreadsheet className="h-4.5 w-4.5" />
            </div>
            <h2 id="csv-modal-title" className="text-base font-bold text-slate-100">
              Импорт подписок из YouTube
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-4 space-y-2 text-xs leading-relaxed text-slate-300 bg-[#0B0E14]/70 rounded-2xl p-3.5 border border-white/[0.05]">
          <li>
            <span className="font-semibold text-blue-400">1.</span> Откройте{' '}
            <span className="font-mono text-slate-200">takeout.google.com</span> и выберите
            только «YouTube и YouTube Music».
          </li>
          <li>
            <span className="font-semibold text-blue-400">2.</span> Внутри раздела отметьте
            пункт «Подписки» и создайте экспорт.
          </li>
          <li>
            <span className="font-semibold text-blue-400">3.</span> Загрузите полученный
            файл <span className="font-mono text-cyan-300">subscriptions.csv</span> ниже.
          </li>
        </ol>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-4 rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
            isDragging
              ? 'border-blue-400 bg-blue-500/10'
              : 'border-white/[0.12] bg-[#0B0E14]/50 hover:border-blue-500/40'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => handleFile(e.target.files?.[0])}
            className="hidden"
          />

          <div className="mx-auto mb-2.5 h-11 w-11 rounded-2xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
            <Upload className="h-5 w-5" />
          </div>

          <p className="text-sm font-medium text-slate-200">
            Выберите файл subscriptions.csv
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Парсинг выполняется локально в браузере, данные сохраняются на устройстве
          </p>

          <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Выбрать CSV-файл
            </button>
            <button
              type="button"
              onClick={() => processCsvContent(SAMPLE_TAKEOUT_CSV)}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Тестовый пример CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
}
