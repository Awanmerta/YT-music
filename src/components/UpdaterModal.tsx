import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  FileArchive,
  KeyRound,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { downloadPortableExe, downloadProjectZip } from '../utils/downloadZip';

export const LOCKED_UPDATE_SOURCE_URL = 'https://github.com/Awaaninajaawang/YT-music';

export interface BuildManifestInfo {
  version: string;
  buildHash: string;
  dependenciesHash: string;
  fileCount: number;
  generatedAt: number;
}

export interface UpdaterConfigResponse {
  sourceUrl: string;
  hasGithubToken: boolean;
  autoCheck: boolean;
  autoInstall: boolean;
  installedHash: string;
  lastCheckedAt: number | null;
  local: BuildManifestInfo;
  isLocalhost: boolean;
  isHostedPreview: boolean;
  isPortableExe?: boolean;
  backendNeedsRestart?: boolean;
}

export interface UpdateCheckResult {
  status: 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'auth-required' | 'error';
  sourceType?: 'server' | 'github';
  authUrl?: string;
  error?: string;
  local?: BuildManifestInfo;
  installedHash?: string;
  remote?: {
    version: string;
    buildHash: string;
    generatedAt?: number;
  };
}

interface UpdaterModalProps {
  open: boolean;
  onClose: () => void;
  config: UpdaterConfigResponse | null;
  checkResult: UpdateCheckResult;
  isInstalling: boolean;
  installSuccess: { filesWritten: number; depsChanged: boolean } | null;
  onRefreshCheck: (overrideSourceUrl?: string) => Promise<void>;
  onSaveConfig: (next: {
    sourceUrl: string;
    autoCheck: boolean;
    autoInstall: boolean;
    githubToken?: string;
    clearToken?: boolean;
  }) => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onAuthSource: () => Promise<void>;
  onApplyLocalZip: (file: File) => Promise<void>;
  onRestartApp: () => Promise<void>;
}

export function UpdaterModal({
  open,
  onClose,
  config,
  checkResult,
  isInstalling,
  installSuccess,
  onRefreshCheck,
  onSaveConfig,
  onInstallUpdate,
  onAuthSource,
  onApplyLocalZip,
  onRestartApp,
}: UpdaterModalProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenField, setShowTokenField] = useState(false);
  const [autoCheck, setAutoCheck] = useState(config?.autoCheck ?? true);
  const [autoInstall, setAutoInstall] = useState(config?.autoInstall ?? false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingExe, setDownloadingExe] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadExe = useCallback(async () => {
    setDownloadingExe(true);
    setDownloadError(null);
    try {
      await downloadPortableExe();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Failed to download portable .exe');
    } finally {
      setDownloadingExe(false);
    }
  }, []);

  useEffect(() => {
    if (!config) return;
    setAutoCheck(config.autoCheck);
    setAutoInstall(config.autoInstall);
  }, [config]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleSaveToken = useCallback(async () => {
    if (!tokenInput.trim()) return;
    setSavingConfig(true);
    setSaveError(null);
    try {
      await onSaveConfig({
        sourceUrl: LOCKED_UPDATE_SOURCE_URL,
        autoCheck,
        autoInstall,
        githubToken: tokenInput.trim(),
      });
      setTokenInput('');
      await onRefreshCheck(LOCKED_UPDATE_SOURCE_URL);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save GitHub token');
    } finally {
      setSavingConfig(false);
    }
  }, [autoCheck, autoInstall, tokenInput, onSaveConfig, onRefreshCheck]);

  if (!open) return null;

  const isElectron =
    typeof window !== 'undefined' && Boolean(window.ytmDesktop?.isElectron);
  const hasElectronUpdaterIpc =
    typeof window !== 'undefined' &&
    Boolean(window.ytmDesktop?.isElectron && typeof window.ytmDesktop?.checkRemoteUpdate === 'function');
  const canSelfUpdate = Boolean(config?.isLocalhost && !config?.isHostedPreview);
  const localHash =
    config?.installedHash ||
    config?.local?.buildHash ||
    (typeof __APP_BUILD_HASH__ !== 'undefined' ? __APP_BUILD_HASH__ : 'dev');
  const localFileCount =
    config?.local?.fileCount ||
    (typeof __APP_FILE_COUNT__ !== 'undefined' ? __APP_FILE_COUNT__ : 0);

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
        aria-label="Desktop Auto-Updater"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
              <ArrowUpCircle size={19} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                Desktop Auto-Updater
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Update app files in-place without reinstalling or wiping dependencies.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Auto-Updater dialog"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Hosted Web Preview / Stale Local Backend Notice */}
        {config?.backendNeedsRestart && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-1">
            <p className="font-semibold">
              Older background server detected on port 3000
            </p>
            <p className="text-[11px] opacity-90">
              GitHub checks work now, but to install updates in-place, close YT Music and any background Node/cmd window (or end Node.js in Task Manager), then reopen the app so the updated server starts.
            </p>
          </div>
        )}
        {!canSelfUpdate && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-2">
            <p className="font-medium">
              {isElectron
                ? 'Your local updater backend is not active on this session yet.'
                : 'You are viewing the web preview. Auto-install runs inside your local Windows 11 desktop installation.'}
            </p>
            <p className="text-[11px] opacity-85">
              {isElectron
                ? 'Close any older background node/tsx window on port 3000 or extract the package below once over your folder so in-place patching can write files.'
                : 'You can test update checks against your GitHub repo here. To apply updates in-place on your PC, download and extract the package once.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingZip || downloadingExe}
                onClick={async () => {
                  setDownloadingZip(true);
                  setDownloadError(null);
                  try {
                    await downloadProjectZip();
                  } catch (err) {
                    setDownloadError(err instanceof Error ? err.message : 'Failed to download package .zip');
                  } finally {
                    setDownloadingZip(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {downloadingZip ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                <span>{downloadingZip ? 'Packing .zip...' : 'Download Latest Package (.zip)'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingExe || downloadingZip}
                onClick={() => void handleDownloadExe()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-amber-100 text-xs font-semibold transition-colors disabled:opacity-60"
                title="Download standalone Windows portable .exe (no installer)"
              >
                {downloadingExe ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />}
                <span>{downloadingExe ? 'Fetching .exe...' : 'Download Portable (.exe)'}</span>
              </button>
            </div>
            {downloadError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-300 leading-relaxed">
                {downloadError}
              </p>
            )}
          </div>
        )}

        {/* Current & Remote Build Status Card */}
        <div className="rounded-lg border border-black/10 dark:border-white/10 bg-zinc-50 dark:bg-[#19191d] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div>
              <span className="text-zinc-500 dark:text-zinc-400">Installed build: </span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-white">
                {localHash}
              </span>
              {localFileCount > 0 ? (
                <span className="text-zinc-400 dark:text-zinc-500 ml-1.5">
                  ({localFileCount} files)
                </span>
              ) : null}
            </div>
            <button
              type="button"
              disabled={checkResult.status === 'checking' || isInstalling}
              onClick={() => void onRefreshCheck()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-black/10 dark:border-white/15 bg-white dark:bg-[#242429] text-zinc-700 dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 text-[11px] font-medium disabled:opacity-50"
            >
              <RefreshCw
                size={12}
                className={checkResult.status === 'checking' ? 'animate-spin' : ''}
              />
              <span>{checkResult.status === 'checking' ? 'Checking...' : 'Check Now'}</span>
            </button>
          </div>

          {installSuccess ? (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-black/5 dark:border-white/10">
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 size={16} className="shrink-0" />
                <span>
                  Updated {installSuccess.filesWritten} files
                  {installSuccess.depsChanged ? ' & synced packages' : ''}! Restart to apply.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void onRestartApp()}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <RotateCw size={13} />
                <span>Restart Now</span>
              </button>
            </div>
          ) : checkResult.status === 'update-available' && checkResult.remote ? (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-black/5 dark:border-white/10">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <Sparkles size={13} />
                  <span>New update ready ({checkResult.remote.buildHash})</span>
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {checkResult.remote.version}
                </p>
              </div>
              {canSelfUpdate && (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => void onInstallUpdate()}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  {isInstalling ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  <span>{isInstalling ? 'Updating...' : 'Update & Restart'}</span>
                </button>
              )}
            </div>
          ) : checkResult.status === 'up-to-date' ? (
            <div className="flex items-center gap-2 pt-2 border-t border-black/5 dark:border-white/10 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={15} />
              <span>You are on the latest build.</span>
            </div>
          ) : checkResult.status === 'auth-required' ? (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-black/5 dark:border-white/10">
              <div className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
                <KeyRound size={15} className="shrink-0 mt-0.5" />
                <span>
                  {hasElectronUpdaterIpc
                    ? 'Source requires a one-time sign-in in Electron to pull updates.'
                    : 'Source requires Google session sign-in, or use a GitHub repo / .zip file below.'}
                </span>
              </div>
              {hasElectronUpdaterIpc && (
                <button
                  type="button"
                  onClick={() => void onAuthSource()}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shrink-0"
                >
                  Sign in
                </button>
              )}
            </div>
          ) : checkResult.status === 'error' ? (
            <div className="flex items-start gap-2 pt-2 border-t border-black/5 dark:border-white/10 text-xs text-rose-500 dark:text-rose-400">
              <ShieldAlert size={15} className="shrink-0 mt-0.5" />
              <span className="break-words">{checkResult.error || 'Could not reach update source.'}</span>
            </div>
          ) : null}
        </div>

        {/* Locked Update Source Repository + GitHub Token */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <Lock size={12} className="text-zinc-400" />
              <span>Update Repository (Locked)</span>
            </span>
            <button
              type="button"
              onClick={() => setShowTokenField((v) => !v)}
              className="text-[11px] font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              {showTokenField ? 'Hide token' : config?.hasGithubToken ? 'Manage token' : 'Private repo token'}
            </button>
          </div>
          <div
            className="flex items-center justify-between gap-2 h-9 px-3 rounded-lg border border-black/10 dark:border-white/10 bg-zinc-100/70 dark:bg-[#161619] text-xs font-mono text-zinc-600 dark:text-zinc-300 select-all"
            aria-label="Locked update repository"
            title="Update repository is permanently locked"
          >
            <span className="truncate">{LOCKED_UPDATE_SOURCE_URL}</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-sans font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">
              <Lock size={11} />
              <span>Locked</span>
            </span>
          </div>
          {saveError && (
            <p className="text-[11px] text-rose-500 dark:text-rose-400">{saveError}</p>
          )}

          {showTokenField && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => {
                  setTokenInput(e.target.value);
                  if (saveError) setSaveError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && tokenInput.trim() && !savingConfig) {
                    e.preventDefault();
                    void handleSaveToken();
                  }
                }}
                placeholder={
                  config?.hasGithubToken
                    ? 'Token saved (enter new token to replace)'
                    : 'GitHub Personal Access Token (private repo)'
                }
                aria-label="GitHub access token"
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-zinc-50 dark:bg-[#161619] text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500"
              />
              <button
                type="button"
                disabled={savingConfig || !tokenInput.trim()}
                onClick={() => void handleSaveToken()}
                className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 text-xs font-semibold shrink-0"
              >
                {savingConfig ? 'Saving...' : 'Save'}
              </button>
              {config?.hasGithubToken && (
                <button
                  type="button"
                  onClick={() =>
                    void onSaveConfig({
                      sourceUrl: LOCKED_UPDATE_SOURCE_URL,
                      autoCheck,
                      autoInstall,
                      clearToken: true,
                    })
                  }
                  className="h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 text-[11px] font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        {/* Automation Toggles & Manual .zip Patch */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !autoCheck;
              setAutoCheck(next);
              void onSaveConfig({
                sourceUrl: LOCKED_UPDATE_SOURCE_URL,
                autoCheck: next,
                autoInstall,
              });
            }}
            className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
              autoCheck
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <span>Auto-check on launch</span>
            <span className="text-[10px] font-semibold">{autoCheck ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            disabled={!canSelfUpdate}
            onClick={() => {
              const next = !autoInstall;
              setAutoInstall(next);
              void onSaveConfig({
                sourceUrl: LOCKED_UPDATE_SOURCE_URL,
                autoCheck,
                autoInstall: next,
              });
            }}
            className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
              autoInstall
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400'
            }`}
          >
            <span>Auto-install updates</span>
            <span className="text-[10px] font-semibold">{autoInstall ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        {canSelfUpdate && (
          <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Patch from a <code className="font-mono">.zip</code> or grab the standalone portable <code className="font-mono">.exe</code>:
              </span>
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void onApplyLocalZip(file);
                }}
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={downloadingExe}
                  onClick={() => void handleDownloadExe()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] text-xs font-medium text-zinc-800 dark:text-zinc-200 disabled:opacity-50"
                  title="Download standalone Windows portable .exe (not installer)"
                >
                  {downloadingExe ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />}
                  <span>{downloadingExe ? 'Fetching...' : 'Portable .exe'}</span>
                </button>
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => zipInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] text-xs font-medium text-zinc-800 dark:text-zinc-200 disabled:opacity-50"
                >
                  <FileArchive size={13} />
                  <span>Install .zip</span>
                </button>
              </div>
            </div>
            {downloadError && (
              <p className="text-[11px] text-rose-500 dark:text-rose-400 leading-relaxed">
                {downloadError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
