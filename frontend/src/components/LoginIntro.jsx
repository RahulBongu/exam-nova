import { useCallback, useEffect, useRef, useState } from "react";
import { ExamNovaLogo } from "./ExamNovaLogo";
import "./LoginIntro.css";

const STAGE_KEY = "examnova_intro_stage";
const VIDEO_SRC = "/media/intro.mp4";
const POSTER_SRC = "/media/intro-poster.jpg";

function readInitialStage() {
  try {
    const saved = sessionStorage.getItem(STAGE_KEY);
    // Re-show the mini-player after a reload even if it was closed earlier in this tab.
    if (saved === "mini" || saved === "done") return "mini";
  } catch {
    // ignore storage errors
  }
  return "splash";
}

function saveStage(stage) {
  try {
    sessionStorage.setItem(STAGE_KEY, stage);
  } catch {
    // ignore storage errors
  }
}

function SoundIcon({ muted }) {
  if (muted) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5L6 9H2v6h4l5 4V5z" />
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5L6 9H2v6h4l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 010 7" />
      <path d="M19 5a10 10 0 010 14" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  );
}

export function LoginIntro() {
  const [stage, setStage] = useState(readInitialStage);
  const [splashFading, setSplashFading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [autoplayMutedFallback, setAutoplayMutedFallback] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const videoRef = useRef(null);
  const modalVideoRef = useRef(null);
  const expandTimeRef = useRef(0);

  const reducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  const goToMini = useCallback(() => {
    setSplashFading(true);
    saveStage("mini");
    window.setTimeout(() => {
      setStage("mini");
      setSplashFading(false);
    }, 280);
  }, []);

  const dismissMini = useCallback(() => {
    videoRef.current?.pause();
    modalVideoRef.current?.pause();
    setExpanded(false);
    saveStage("done");
    setStage("done");
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    setAutoplayMutedFallback(false);
    if (!nextMuted) {
      video.play().catch(() => {});
    }
  }, []);

  const openExpanded = useCallback(() => {
    const mini = videoRef.current;
    if (mini) {
      expandTimeRef.current = mini.currentTime || 0;
      mini.pause();
    }
    setExpanded(true);
  }, []);

  const closeExpanded = useCallback(() => {
    const modal = modalVideoRef.current;
    const resumeAt = modal?.currentTime ?? expandTimeRef.current;
    modal?.pause();
    setExpanded(false);
    const mini = videoRef.current;
    if (mini) {
      mini.currentTime = resumeAt;
      mini.muted = isMuted;
      mini.play().catch(() => {});
    }
  }, [isMuted]);

  const tryUnmute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          setIsMuted(false);
          setAutoplayMutedFallback(false);
        })
        .catch(() => {
          // If the browser still blocks unmuted playback, stay muted and keep playing
          // so tapping never pauses or freezes the video.
          video.muted = true;
          setIsMuted(true);
          setAutoplayMutedFallback(true);
          video.play().catch(() => {});
        });
    } else {
      setIsMuted(false);
      setAutoplayMutedFallback(false);
    }
  }, []);

  // Attempt unmuted playback by default; if the browser blocks cold unmuted autoplay
  // before the first user gesture, play muted so frames never freeze and unlock audio
  // on the first real click/tap (never pointerdown, which pauses on mobile Safari/Chrome).
  useEffect(() => {
    if (stage === "done" || expanded) return undefined;
    const video = videoRef.current;
    if (!video) return undefined;
    if (stage === "splash" && reducedMotion) return undefined;

    let cancelled = false;
    let listening = false;

    const unlockSound = (event) => {
      if (event.target?.closest?.(".intro-mini-btn, .intro-skip-btn, .intro-sound-note")) {
        return;
      }
      const activeVideo = videoRef.current;
      if (!activeVideo) return;
      if (!activeVideo.muted && !activeVideo.paused) {
        cleanupClick();
        return;
      }
      activeVideo.muted = false;
      activeVideo
        .play()
        .then(() => {
          if (!cancelled) {
            setIsMuted(false);
            setAutoplayMutedFallback(false);
            cleanupClick();
          }
        })
        .catch(() => {
          if (cancelled) return;
          activeVideo.muted = true;
          setIsMuted(true);
          setAutoplayMutedFallback(true);
          activeVideo.play().catch(() => {});
        });
    };

    const cleanupClick = () => {
      if (listening) {
        window.removeEventListener("click", unlockSound);
        listening = false;
      }
    };

    const attachClick = () => {
      if (!listening && !cancelled) {
        window.addEventListener("click", unlockSound);
        listening = true;
      }
    };

    async function startVideo() {
      video.muted = false;
      try {
        await video.play();
        if (!cancelled) {
          setIsMuted(false);
          setAutoplayMutedFallback(false);
        }
      } catch {
        if (cancelled) return;
        video.muted = true;
        setIsMuted(true);
        setAutoplayMutedFallback(true);
        try {
          await video.play();
        } catch {
          // Poster remains visible if playback itself is blocked.
        }
        attachClick();
      }
    }

    startVideo();

    return () => {
      cancelled = true;
      cleanupClick();
    };
  }, [stage, expanded, reducedMotion]);

  // Start the expanded modal video at the same timestamp with sound enabled.
  useEffect(() => {
    if (!expanded) return undefined;
    const modal = modalVideoRef.current;
    if (modal) {
      modal.currentTime = expandTimeRef.current;
      modal.muted = false;
      modal.play().catch(() => {});
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") closeExpanded();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded, closeExpanded]);

  if (stage === "done") return null;

  if (stage === "splash") {
    return (
      <div
        className={`intro-splash${splashFading ? " intro-splash--hiding" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="ExamNova intro video"
      >
        <video
          ref={videoRef}
          className="intro-splash-video"
          src={VIDEO_SRC}
          poster={POSTER_SRC}
          playsInline
          preload="auto"
          onTimeUpdate={(event) => {
            const v = event.currentTarget;
            if (v.duration) {
              setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
            }
          }}
          onEnded={goToMini}
        />
        <div className="intro-splash-scrim" aria-hidden="true" />

        <div className="intro-splash-ui">
          <div className="intro-splash-top">
            <div className="intro-splash-brand">
              <ExamNovaLogo size={38} />
              <span>ExamNova</span>
            </div>
            {autoplayMutedFallback && (
              <button
                type="button"
                className="intro-sound-note"
                onClick={tryUnmute}
              >
                Tap for sound
              </button>
            )}
          </div>

          <div className="intro-splash-bottom">
            <div className="intro-splash-progress" aria-hidden="true">
              <span style={{ width: `${progress}%` }} />
            </div>

            <button
              type="button"
              className="intro-skip-btn"
              onClick={goToMini}
            >
              Skip intro →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stage 2: D2 Pure Blue Glass mini-player (right side, default unmuted, Mute/Unmute + Expand + Close)
  return (
    <>
      <aside className="intro-mini" aria-label="ExamNova intro video">
        <video
          ref={videoRef}
          className="intro-mini-video"
          src={VIDEO_SRC}
          poster={POSTER_SRC}
          playsInline
          loop
          preload="auto"
        />
        <div className="intro-mini-foot">
          <span className="intro-mini-label">ExamNova intro</span>
          <div className="intro-mini-actions">
            <button
              type="button"
              className="intro-mini-btn intro-mini-mute"
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute intro video" : "Mute intro video"}
              title={isMuted ? "Unmute" : "Mute"}
            >
              <SoundIcon muted={isMuted} />
            </button>
            <button
              type="button"
              className="intro-mini-btn intro-mini-btn--expand"
              onClick={openExpanded}
              aria-label="Expand intro video"
              title="Expand"
            >
              <ExpandIcon />
            </button>
            <button
              type="button"
              className="intro-mini-btn"
              onClick={dismissMini}
              aria-label="Close intro video"
              title="Close"
            >
              ✕
            </button>
          </div>
        </div>
      </aside>

      {expanded && (
        <div
          className="intro-modal"
          role="dialog"
          aria-modal="true"
          aria-label="ExamNova intro video expanded"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeExpanded();
          }}
        >
          <div className="intro-modal-card">
            <video
              ref={modalVideoRef}
              src={VIDEO_SRC}
              poster={POSTER_SRC}
              controls
              playsInline
            />
            <div className="intro-modal-bar">
              <span>ExamNova intro</span>
              <button
                type="button"
                className="intro-modal-close"
                onClick={closeExpanded}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
