import { useEffect, useState } from 'react';
import { Check, Download, ExternalLink, Laptop, Loader2, X } from 'lucide-react';
import { downloadProjectZip } from '../utils/downloadZip';

interface NewPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string) => void;
}

export function NewPlaylistModal({ open, onClose, onCreate }: NewPlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#222226] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-playlist-title"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="new-playlist-title" className="font-display text-base font-semibold text-zinc-900 dark:text-white">
            New playlist
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onCreate(name.trim(), description.trim() || 'Custom Windows 11 playlist');
            setName('');
            setDescription('');
            onClose();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="pl-name" className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
              Title
            </label>
            <input
              id="pl-name"
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Late Night Coding"
              className="w-full h-9 px-3 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.05] text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-rose-500"
            />
          </div>

          <div>
            <label htmlFor="pl-desc" className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
              Description
            </label>
            <input
              id="pl-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              className="w-full h-9 px-3 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.05] text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 transition-colors"
            >
              Create playlist
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const shortcuts = [
    { keys: 'Space', action: 'Play or pause current track' },
    { keys: 'N', action: 'Skip to next track' },
    { keys: 'P', action: 'Return to previous track' },
    { keys: 'M', action: 'Mute or unmute audio' },
    { keys: 'L', action: 'Like or unlike current track' },
    { keys: 'Ctrl + K', action: 'Focus search bar or paste YouTube URL' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#222226] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
          {shortcuts.map((item) => (
            <div key={item.keys} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-zinc-600 dark:text-zinc-300">{item.action}</span>
              <kbd className="px-2 py-0.5 rounded border border-black/10 dark:border-white/15 bg-black/[0.04] dark:bg-white/[0.06] font-mono text-xs text-zinc-800 dark:text-zinc-200">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface WindowsInstallModalProps {
  open: boolean;
  canPromptInstall: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
  onClose: () => void;
}

export function WindowsInstallModal({
  open,
  canPromptInstall,
  onTriggerNativeInstall,
  onClose,
}: WindowsInstallModalProps) {
  const [installed, setInstalled] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipDone, setZipDone] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#222226] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Install as Windows 11 Desktop App"
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-rose-600/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Laptop size={20} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                Pin to Windows 11 Taskbar & Start Menu
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Run YT Music as a standalone borderless Windows 11 desktop window.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3 text-sm text-zinc-700 dark:text-zinc-300">
          <div className="p-3.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03]">
            <p className="font-medium text-zinc-900 dark:text-white mb-1">
              Microsoft Edge (Built into Windows 11)
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Click the <span className="font-medium text-zinc-800 dark:text-zinc-200">Settings and more (···)</span> menu in the top-right corner, select <span className="font-medium text-zinc-800 dark:text-zinc-200">Apps → Install this site as an app</span>, and check <span className="font-medium text-zinc-800 dark:text-zinc-200">Pin to taskbar</span>.
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03]">
            <p className="font-medium text-zinc-900 dark:text-white mb-1">
              Google Chrome on Windows 11
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Click the <span className="font-medium text-zinc-800 dark:text-zinc-200">Install</span> icon on the right side of the address bar or open <span className="font-medium text-zinc-800 dark:text-zinc-200">⋮ → Cast, save, and share → Install page as app</span>.
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03]">
            <p className="font-medium text-zinc-900 dark:text-white mb-1">
              Download Source Package (.zip) untuk PC Windows 11
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Unduh seluruh file project + <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-black/10 dark:bg-white/10">start-windows.bat</code> &amp; wrapper Electron (<code className="font-mono text-[11px]">electron/main.cjs</code>). Ekstrak di Windows 11 lalu jalankan <code className="font-mono text-[11px]">start-windows.bat</code> (butuh Node.js v22+).
            </p>
          </div>
        </div>

        {zipError && (
          <p className="mt-3 text-xs text-rose-500 dark:text-rose-400">
            {zipError}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={downloadingZip}
            onClick={async () => {
              setZipError(null);
              setDownloadingZip(true);
              try {
                await downloadProjectZip();
                setZipDone(true);
                setTimeout(() => setZipDone(false), 3000);
              } catch (err) {
                setZipError(err instanceof Error ? err.message : 'Download failed');
              } finally {
                setDownloadingZip(false);
              }
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-black/10 dark:border-white/15 bg-black/[0.04] dark:bg-white/[0.06] text-zinc-900 dark:text-white hover:bg-black/[0.08] dark:hover:bg-white/[0.1] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {downloadingZip ? (
              <Loader2 size={14} className="animate-spin" />
            ) : zipDone ? (
              <Check size={14} className="text-emerald-500" />
            ) : (
              <Download size={14} />
            )}
            <span>
              {downloadingZip ? 'Packing .zip...' : zipDone ? 'Downloaded!' : 'Download Source (.zip)'}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-black/10 dark:border-white/15 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap"
            >
              <ExternalLink size={13} />
              <span>Buka Tab Penuh</span>
            </a>

            {canPromptInstall && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await onTriggerNativeInstall();
                  if (ok) setInstalled(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 transition-colors whitespace-nowrap"
              >
                {installed ? <Check size={14} /> : <Laptop size={14} />}
                <span>{installed ? 'Installed' : 'Install Windows App'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
