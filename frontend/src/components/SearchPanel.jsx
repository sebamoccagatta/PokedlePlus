import React from "react";
import ComboList from "./ComboList.jsx";
import { Toast } from "./Toast.jsx";
import {
  Share2,
  CircleDashed,
  Trophy,
  CircleOff,
  Sparkles,
  Lightbulb,
  Gauge,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
} from "lucide-react";
import { LoadingSpinner } from "./Skeleton.jsx";
import { getMaxAttempts } from "../constants/game.js";

export default function SearchPanel({
  q,
  selected,
  results = [],
  hasMore,
  loadingMore,
  searching,
  busy,
  ready = true,
  loadError = false,
  onRetry,
  saveError = false,
  onRetrySave,
  finished,
  won = false,
  attemptsCount = 0,
  error,
  onErrorClose,
  onShare,
  t,
  handleQueryChange,
  handlePick,
  handleTry,
  handleScrollBottom,
  onReset,
  mode,
  dailyProgress,
  globalStreak = 0,
  postGameAction,
  onPostGameAction,
}) {
  const inputRef = React.useRef(null);
  const maxAttempts = getMaxAttempts(mode || "classic");
  const status = won ? "won" : finished ? "lost" : "inProgress";
  const attemptsSafe = Math.min(attemptsCount, maxAttempts);
  const attemptsLeft = Math.max(maxAttempts - attemptsSafe, 0);
  const progressPct = Math.round((attemptsSafe / maxAttempts) * 100);
  const progressVisualPct = status === "won" ? 100 : attemptsSafe === 0 ? 0 : Math.max(progressPct, 6);
  const progressCopy =
    status === "won"
      ? `${t("game.progress_goal_completed_prefix")} ${attemptsSafe} ${t("game.progress_goal_completed_suffix")}`
      : `${t("game.progress_attempts_used")} ${attemptsSafe}/${maxAttempts} · ${attemptsLeft} ${t("game.progress_remaining")}`;

  const safeDailyProgress = {
    completed: Number(dailyProgress?.completed) || 0,
    total: Number(dailyProgress?.total) || 10,
    pct: Number(dailyProgress?.pct) || 0,
  };

  const statusConfig = {
    inProgress: {
      label: t("game.progress_status_in_progress"),
      icon: CircleDashed,
      chip: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
      bar: "bg-indigo-500",
    },
    won: {
      label: t("game.progress_status_won"),
      icon: Trophy,
      chip: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      bar: "bg-emerald-500",
    },
    lost: {
      label: t("game.progress_status_lost"),
      icon: CircleOff,
      chip: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      bar: "bg-rose-500",
    },
  };

  const currentStatus = statusConfig[status];
  const StatusIcon = currentStatus.icon;

  const hintRail = React.useMemo(() => {
    if (finished && won) {
      return {
        title: t("game.hint_rail.won_title"),
        message: t("game.hint_rail.won_message"),
        Icon: Trophy,
        tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
      };
    }

    if (finished) {
      return {
        title: t("game.hint_rail.lost_title"),
        message: t("game.hint_rail.lost_message"),
        Icon: CircleOff,
        tone: "border-rose-500/30 bg-rose-500/10 text-rose-200",
      };
    }

    if (attemptsSafe === 0) {
      return {
        title: t("game.hint_rail.no_attempts_title"),
        message: t("game.hint_rail.no_attempts_message"),
        Icon: Lightbulb,
        tone: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200",
      };
    }

    if (attemptsSafe <= 2) {
      return {
        title: t("game.hint_rail.early_title"),
        message: t("game.hint_rail.early_message"),
        Icon: Gauge,
        tone: "border-sky-500/30 bg-sky-500/10 text-sky-200",
      };
    }

    if (attemptsLeft <= 2) {
      return {
        title: t("game.hint_rail.near_limit_title"),
        message: t("game.hint_rail.near_limit_message"),
        Icon: AlertTriangle,
        tone: "border-amber-500/30 bg-amber-500/10 text-amber-200",
      };
    }

    return {
      title: t("game.hint_rail.mid_title"),
      message: t("game.hint_rail.mid_message"),
      Icon: CircleDashed,
      tone: "border-violet-500/30 bg-violet-500/10 text-violet-200",
    };
  }, [attemptsLeft, attemptsSafe, finished, t, won]);

  const HintIcon = hintRail.Icon;

  React.useEffect(() => {
    const handleKeyDown = (e) => {
      // Focus search with '/' if not typing in an input
      if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
        e.preventDefault();
        inputRef.current?.focus();
      }
      
      // Close error with Escape
      if (e.key === "Escape" && error) {
        onErrorClose?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [error, onErrorClose]);

  return (
    <div className={`rounded-[32px] border border-app bg-surface p-6 md:p-8 shadow-card transition-all ${error ? "animate-shake border-rose-500/50" : ""}`}>
      <div>
        {!finished && (
          <div className="mb-5 rounded-2xl border border-app bg-surface-soft p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.16em] text-muted">
                  {t("game.progress_title")}
                </p>
                <p className="text-sm text-muted">
                  {progressCopy}
                </p>
              </div>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${currentStatus.chip}`}>
                <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {currentStatus.label}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full border border-app bg-surface">
              <div
                className={`h-full rounded-full transition-all duration-300 ${currentStatus.bar}`}
                style={{ width: `${progressVisualPct}%` }}
              />
            </div>
          </div>
        )}

        {finished && (
          <div className={`mb-4 rounded-2xl border px-4 py-4 ${won ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100" : "border-rose-500/30 bg-rose-500/10 text-rose-100"}`}>
            <p className="text-[11px] font-black uppercase tracking-[0.14em] opacity-90">
              {t("game.session_summary.title")}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-white/15 bg-black/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.12em] opacity-80">{t("game.session_summary.result")}</p>
                <p className="text-sm font-extrabold">{won ? t("game.progress_status_won") : t("game.progress_status_lost")}</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-black/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.12em] opacity-80">{t("game.session_summary.attempts")}</p>
                <p className="text-sm font-extrabold">{attemptsSafe}/{maxAttempts}</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-black/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.12em] opacity-80">{t("game.session_summary.daily_progress")}</p>
                <p className="text-sm font-extrabold">{safeDailyProgress.completed}/{safeDailyProgress.total} ({safeDailyProgress.pct}%)</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-black/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.12em] opacity-80">{t("game.session_summary.global_streak")}</p>
                <p className="text-sm font-extrabold">{globalStreak} 🔥</p>
              </div>
            </div>
            <p className="mt-3 text-xs opacity-90">{t("game.finished_return_cta")}</p>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                onClick={onShare}
                className="flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-500/20 w-full sm:w-auto"
              >
                <Share2 className="h-4 w-4" />
                {t("game.share")}
              </button>

              {mode === "infinite" && (
                <button
                  onClick={onReset}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-500/20 w-full sm:w-auto"
                >
                  {t("game.new_game")}
                </button>
              )}

              {mode !== "infinite" && postGameAction && (
                <button
                  onClick={onPostGameAction}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-6 py-3 text-sm font-extrabold text-white hover:bg-white/20 transition-colors w-full sm:w-auto"
                  aria-label={postGameAction.label}
                >
                  {postGameAction.type === "next-mode" ? (
                    <ArrowRight className="h-4 w-4" />
                  ) : (
                    <CalendarDays className="h-4 w-4" />
                  )}
                  {postGameAction.label}
                </button>
              )}
            </div>

            {mode !== "infinite" && postGameAction?.type === "come-back-tomorrow" && (
              <p className="mt-2 text-xs opacity-90">{t("game.daily_loop.tomorrow_hint")}</p>
            )}
          </div>
        )}

        <div className="text-sm font-bold text-strong mb-4">
          {finished ? t("game.win_title") : t("game.guess_title")}
        </div>
        <div className={`rounded-2xl border border-app bg-surface-soft p-3 transition-opacity ${finished ? "opacity-60" : "opacity-100"}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <label htmlFor="pokemon-search" className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              {t("game.search_title")}
            </label>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {selected ? `${t("game.selected_label_short")} ${selected.name}` : t("game.selected_empty")}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="pokemon-search"
              ref={inputRef}
              value={q}
              onChange={handleQueryChange}
              disabled={finished}
              placeholder={finished ? t("game.search_locked_placeholder") : t("game.search_placeholder")}
              className="w-full sm:flex-1 rounded-2xl border-2 input-surface px-5 py-4 text-base font-semibold outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-35 transition-all placeholder:text-muted-2"
            />

          {!finished && (
            <button
              onClick={handleTry}
              disabled={!selected || busy || !ready}
              className="rounded-2xl border-2 border-b-[3px] border-indigo-500 bg-indigo-500 px-8 py-4 text-sm font-extrabold text-white hover:bg-indigo-600 hover:border-indigo-600 transition-all disabled:opacity-50 disabled:pointer-events-none w-full sm:w-auto active:translate-y-[2px] active:border-b-2 shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2 min-w-[140px]"
            >
              {busy ? (
                <>
                  <LoadingSpinner size="sm" className="text-white" />
                  {t("game.try_busy")}
                </>
              ) : !selected ? t("game.try_pick_first") : t("game.try")}
            </button>
          )}
          </div>
        </div>

        <div
          className={`mt-4 rounded-2xl border px-4 py-3 ${hintRail.tone}`}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-start gap-3">
            <HintIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.14em]">
                {t("game.hint_rail.title")}
              </p>
              <p className="mt-0.5 text-sm font-bold">{hintRail.title}</p>
              <p className="mt-0.5 text-xs opacity-90">{hintRail.message}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <div className="space-y-1">
            <div className="text-xs text-muted">
              {finished ? t("game.win_message") : selected ? t("game.try_ready_hint") : t("game.tip")}
            </div>
            <div className="text-xs text-muted">
              {t("game.attempts_label")} {attemptsCount}/{maxAttempts}
            </div>
            <div className="text-[10px] text-muted-2 hidden md:block">
              {t("game.keyboard_tip")}
            </div>
          </div>
        </div>

        {!finished && (results.length > 0 || searching) && (
          <div className="mt-6 border-t border-app pt-6">
            <ComboList
              items={results}
              onPick={handlePick}
              disabled={busy || finished || !ready}
              onScrollBottom={handleScrollBottom}
              loadingMore={loadingMore}
              searching={searching}
              hasMore={hasMore}
              t={t}
            />
          </div>
        )}
      </div>

      {/* Sin onClose a propósito: no vence, es la salida de una carga fallida. */}
      {(loadError || saveError) && (
        <div className="mt-4">
          <Toast kind="error" title={t("game.error_title")}>
            {t(loadError ? "game.meta_error" : "game.save_error")}{" "}
            <button
              type="button"
              onClick={loadError ? onRetry : onRetrySave}
              className="ml-2 rounded-lg border border-white/40 px-3 py-1 text-xs font-bold text-white hover:bg-white/20"
            >
              {t("game.retry")}
            </button>
          </Toast>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <Toast
            kind="error"
            title={t("game.error_title")}
            onClose={onErrorClose}
          >
            {error}
          </Toast>
        </div>
      )}
    </div>
  );
}
