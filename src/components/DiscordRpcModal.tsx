import { useEffect, useState } from 'react';
import { CheckCircle2, Disc3, ExternalLink, Loader2, Radio, Trash2, X } from 'lucide-react';
import { formatTime } from '../data/catalog';
import { Track } from '../types/music';

export const DEFAULT_DISCORD_SMALL_LOGO = 'https://music.youtube.com/img/favicon_144.png';

export type DiscordRpcConnectionState =
  | 'disabled'
  | 'needs_client_id'
  | 'waiting_for_discord'
  | 'connecting'
  | 'connected'
  | 'error';

export interface DiscordRpcStatusInfo {
  enabled: boolean;
  clientId: string;
  smallImage?: string;
  hasClientId: boolean;
  status: DiscordRpcConnectionState;
  discordUser: string | null;
  lastError: string | null;
  activityTitle: string;
}

interface DiscordRpcModalProps {
  open: boolean;
  onClose: () => void;
  rpcStatus: DiscordRpcStatusInfo;
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  trackDuration: number;
  onSaveConfig: (enabled: boolean, clientId: string, smallImage: string) => Promise<void>;
  onClearActivity: () => Promise<void>;
}

export function DiscordRpcModal({
  open,
  onClose,
  rpcStatus,
  currentTrack,
  isPlaying,
  currentTime,
  trackDuration,
  onSaveConfig,
  onClearActivity,
}: DiscordRpcModalProps) {
  const [clientIdInput, setClientIdInput] = useState(rpcStatus.clientId || '');
  const [smallImageInput, setSmallImageInput] = useState(
    rpcStatus.smallImage ?? DEFAULT_DISCORD_SMALL_LOGO
  );
  const [enabledInput, setEnabledInput] = useState(rpcStatus.enabled);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClientIdInput(rpcStatus.clientId || '');
    setSmallImageInput(rpcStatus.smallImage ?? DEFAULT_DISCORD_SMALL_LOGO);
    setEnabledInput(rpcStatus.enabled);
  }, [open, rpcStatus.clientId, rpcStatus.smallImage, rpcStatus.enabled]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const badgeConfig: Record<
    DiscordRpcConnectionState,
    { label: string; cls: string }
  > = {
    connected: {
      label: rpcStatus.discordUser ? `Connected · ${rpcStatus.discordUser}` : 'Connected to Discord',
      cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
    },
    connecting: {
      label: 'Connecting to Discord IPC...',
      cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
    },
    waiting_for_discord: {
      label: 'Waiting for Discord Desktop app',
      cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
    },
    needs_client_id: {
      label: 'Needs Discord Application ID',
      cls: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
    },
    disabled: {
      label: 'Disabled',
      cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
    },
    error: {
      label: 'Connection Error',
      cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    },
  };

  const activeBadge = badgeConfig[rpcStatus.status];
  const pct =
    trackDuration > 0 ? Math.max(0, Math.min(100, (currentTime / trackDuration) * 100)) : 0;
  const previewSmallLogo =
    smallImageInput.trim() && /^https?:\/\//i.test(smallImageInput.trim())
      ? smallImageInput.trim()
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#222226] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Discord Rich Presence"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                Discord Rich Presence
              </h2>
              <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${activeBadge.cls}`}>
                {activeBadge.label}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Title aktivitas: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{rpcStatus.activityTitle}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Discord RPC dialog"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Live Discord Activity Card Preview */}
        <div className="rounded-xl bg-[#111214] border border-white/10 p-3.5 text-zinc-100">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-2.5">
            <span className="flex items-center gap-1.5">
              <Radio size={11} className={isPlaying ? 'text-emerald-400' : 'text-zinc-500'} />
              <span>Listening to {rpcStatus.activityTitle}</span>
            </span>
            <span>{isPlaying ? 'LIVE' : 'PAUSED'}</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative w-14 h-14 shrink-0">
              <div className="w-14 h-14 rounded-lg overflow-hidden bg-zinc-800 flex items-center justify-center">
                {currentTrack?.artwork ? (
                  <img
                    src={currentTrack.artwork}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Disc3 size={24} className="text-zinc-500" />
                )}
              </div>
              {previewSmallLogo && (
                <img
                  src={previewSmallLogo}
                  alt="Small RPC badge"
                  referrerPolicy="no-referrer"
                  className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full object-cover border-2 border-[#111214] bg-zinc-900"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">
                {currentTrack?.title || 'No track selected'}
              </p>
              <p className="text-xs text-zinc-300 truncate">
                {currentTrack
                  ? `by ${currentTrack.artist} (${formatTime(currentTime)} / ${formatTime(trackDuration)})`
                  : 'Play a song to broadcast'}
              </p>
              <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                {currentTrack?.album || rpcStatus.activityTitle}
              </p>
            </div>
          </div>

          {currentTrack && (
            <div className="mt-3 space-y-1">
              <div className="h-1 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-zinc-400 tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(trackDuration)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Configuration Form */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await onSaveConfig(enabledInput, clientIdInput.trim(), smallImageInput.trim());
            } finally {
              setSaving(false);
            }
          }}
          className="space-y-3"
        >
          <label className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.03] cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                Enable Discord Rich Presence
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Terhubung otomatis ke Discord Desktop via Windows Named Pipe (IPC)
              </p>
            </div>
            <input
              type="checkbox"
              checked={enabledInput}
              onChange={(e) => setEnabledInput(e.target.checked)}
              className="w-4 h-4 accent-[#5865F2] cursor-pointer"
            />
          </label>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="discord-client-id"
                className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Discord Application ID (Client ID)
              </label>
              <a
                href="https://discord.com/developers/applications"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5865F2] hover:underline"
              >
                <span>Discord Developer Portal</span>
                <ExternalLink size={11} />
              </a>
            </div>
            <input
              id="discord-client-id"
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder="Paste Application ID (18-20 digit angka)"
              className="w-full h-9 px-3 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.05] text-xs font-mono text-zinc-900 dark:text-white focus:outline-none focus:border-[#5865F2]"
            />
          </div>

          <div>
            <label
              htmlFor="discord-small-image"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Small Logo Badge (URL Gambar HTTPS atau Asset Key)
            </label>
            <input
              id="discord-small-image"
              type="text"
              value={smallImageInput}
              onChange={(e) => setSmallImageInput(e.target.value)}
              placeholder="https://... atau nama Art Asset Discord"
              className="w-full h-9 px-3 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.05] text-xs font-mono text-zinc-900 dark:text-white focus:outline-none focus:border-[#5865F2]"
            />
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
              Mengatur logo bulat kecil di pojok cover lagu. Untuk logo kecil di daftar member &amp; header status <span className="font-semibold text-zinc-800 dark:text-zinc-200">Amerta&apos;s</span>, upload gambar di <span className="font-semibold text-zinc-800 dark:text-zinc-200">Developer Portal → General Information → App Icon</span> (badge seperti &ldquo;STEP&rdquo; di samping nickname adalah Discord Server Tag, tidak diatur lewat RPC).
            </p>
          </div>

          {rpcStatus.lastError && rpcStatus.status !== 'connected' && (
            <p className="text-[11.5px] text-amber-500 dark:text-amber-400">
              {rpcStatus.lastError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => void onClearActivity()}
              disabled={rpcStatus.status !== 'connected'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-black/10 dark:border-white/10 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] disabled:opacity-40 transition-colors"
            >
              <Trash2 size={13} />
              <span>Clear Status</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                {saving ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={13} />
                )}
                <span>Save &amp; Connect</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
