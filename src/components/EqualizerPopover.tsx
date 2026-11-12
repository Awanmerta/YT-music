import { RotateCcw } from 'lucide-react';
import { EQ_PRESETS } from '../data/catalog';
import { EqBand, EqPresetName } from '../types/music';

interface EqualizerPopoverProps {
  bands: EqBand[];
  activePreset: EqPresetName | 'Custom';
  crossfadeSeconds: number;
  onBandChange: (index: number, gain: number) => void;
  onSelectPreset: (preset: EqPresetName) => void;
  onCrossfadeChange: (seconds: number) => void;
  onClose: () => void;
}

const CROSSFADE_OPTIONS = [0, 3, 5, 8, 10];

export function EqualizerPopover({
  bands,
  activePreset,
  crossfadeSeconds,
  onBandChange,
  onSelectPreset,
  onCrossfadeChange,
  onClose,
}: EqualizerPopoverProps) {
  const presetNames = Object.keys(EQ_PRESETS) as EqPresetName[];

  return (
    <div
      className="w-[340px] rounded-xl border border-black/10 dark:border-white/[0.1] bg-white/95 dark:bg-[#232327]/95 backdrop-blur-2xl shadow-2xl p-4 z-50"
      role="dialog"
      aria-label="5-Band Graphic Equalizer and Crossfade"
    >
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            5-Band Equalizer
          </h3>
          <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
            Active profile: {activePreset}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectPreset('Flat')}
            title="Reset to Flat"
            aria-label="Reset equalizer to Flat"
            className="h-7 px-2 flex items-center gap-1 rounded-md text-xs text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-2 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            Done
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className="flex flex-wrap gap-1.5 mb-4">
        {presetNames.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => onSelectPreset(preset)}
            className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap ${
              activePreset === preset
                ? 'bg-rose-600 text-white'
                : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      {/* 5 Vertical Sliders */}
      <div className="grid grid-cols-5 gap-2 pt-1 pb-2">
        {bands.map((band, idx) => (
          <div key={band.label} className="flex flex-col items-center gap-2">
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {band.gain > 0 ? `+${band.gain}` : band.gain}dB
            </span>
            <div className="h-28 flex items-center justify-center">
              <input
                type="range"
                min={-18}
                max={18}
                step={1}
                value={band.gain}
                onChange={(e) => onBandChange(idx, Number(e.target.value))}
                aria-label={`${band.label} equalizer band`}
                className="w-24 -rotate-90 accent-rose-600 cursor-pointer"
              />
            </div>
            <span className="text-[11px] font-mono font-medium text-zinc-700 dark:text-zinc-300">
              {band.label}
            </span>
          </div>
        ))}
      </div>

      {/* Audio Engine Notice */}
      <div className="mt-2.5 p-2 rounded-lg bg-black/[0.04] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.06] text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
        <div className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-200 mb-0.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
          <span>±18dB High-Dynamic Range EQ</span>
        </div>
        <p>
          Equalizer aktif pada audio internal / local tracks. Di browser, audio YouTube dilindungi oleh Same-Origin Security (di versi desktop .exe / Electron, audio YouTube di-route langsung via audio sink).
        </p>
      </div>

      {/* Crossfade Controls */}
      <div className="mt-3 pt-3 border-t border-black/[0.08] dark:border-white/[0.08]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Audio Crossfade
          </span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            {crossfadeSeconds === 0 ? 'Off' : `${crossfadeSeconds}s`}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {CROSSFADE_OPTIONS.map((sec) => {
            const active = crossfadeSeconds === sec;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => onCrossfadeChange(sec)}
                className={`py-1 rounded-md text-[11.5px] font-medium transition-colors ${
                  active
                    ? 'bg-rose-600 text-white'
                    : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                }`}
              >
                {sec === 0 ? 'Off' : `${sec}s`}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
