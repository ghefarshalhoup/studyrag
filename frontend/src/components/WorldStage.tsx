import { useEffect, useRef, useState } from "react";
import "../styles/stage.css";

interface WorldStageProps {
  mode: "scroll" | "room";
  onScrollProgress?: (p: number) => void;
}

const PLANE_URLS = [
  "/stage/plane0-backdrop.webp",
  "/stage/plane1-midground.webp",
  "/stage/plane2-wing-left.webp",
  "/stage/plane2-wing-right.webp",
];

export function WorldStage({ mode, onScrollProgress }: WorldStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  // Coordinate preloading of all four planes before revealing stage
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      PLANE_URLS.map(
        (src) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = src;
          })
      )
    ).then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Single rAF scroll + gentle pointer parallax loop (zero React re-renders per frame)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (mode !== "scroll" || reducedMotion) {
      el.style.setProperty("--sc-p", "0");
      el.style.setProperty("--sc-px", "0");
      el.style.setProperty("--sc-py", "0");
      return;
    }

    let rafId = 0;
    let currentP = 0;
    let targetP = 0;
    let currentPx = 0;
    let targetPx = 0;
    let currentPy = 0;
    let targetPy = 0;

    const computeScrollTarget = () => {
      const track = document.getElementById("hero-scroll-track");
      if (!track) {
        targetP = 0;
        return;
      }
      const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
      const y = window.scrollY;
      targetP = Math.max(0, Math.min(1, y / maxScroll));
    };

    const applyProgress = (p: number) => {
      el.style.setProperty("--sc-p", p.toFixed(4));
      const coverEl = document.getElementById("cover-root");
      if (coverEl) {
        coverEl.style.setProperty("--cover-p", p.toFixed(4));
      }
      if (onScrollProgress) {
        onScrollProgress(p);
      }
    };

    const onScroll = () => {
      computeScrollTarget();
      // Hand-paced scroll: write target directly so scroll feels crisp and never lags behind
      currentP = targetP;
      applyProgress(currentP);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      targetPx = (e.clientX / window.innerWidth - 0.5) * 2;
      targetPy = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const tick = () => {
      computeScrollTarget();
      currentP += (targetP - currentP) * 0.35;
      currentPx += (targetPx - currentPx) * 0.08;
      currentPy += (targetPy - currentPy) * 0.08;

      if (Math.abs(targetP - currentP) < 0.0005) currentP = targetP;

      applyProgress(currentP);
      el.style.setProperty("--sc-px", currentPx.toFixed(4));
      el.style.setProperty("--sc-py", currentPy.toFixed(4));
      rafId = window.requestAnimationFrame(tick);
    };

    computeScrollTarget();
    currentP = targetP;
    applyProgress(currentP);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, [mode, onScrollProgress]);

  return (
    <div
      ref={stageRef}
      className={`world-stage ${mode === "room" ? "world-stage--room" : "world-stage--scroll"} ${
        ready ? "is-ready" : ""
      }`}
      aria-hidden="true"
    >
      <div className="world-plane world-plane--backdrop">
        <img
          src="/stage/plane0-backdrop.webp"
          alt=""
          width={1408}
          height={768}
          decoding="async"
        />
      </div>
      <div className="world-plane world-plane--midground">
        <img
          src="/stage/plane1-midground.webp"
          alt=""
          width={1408}
          height={768}
          decoding="async"
        />
      </div>
      <div className="world-wing world-wing--left">
        <img
          src="/stage/plane2-wing-left.webp"
          alt=""
          width={704}
          height={768}
          decoding="async"
        />
      </div>
      <div className="world-wing world-wing--right">
        <img
          src="/stage/plane2-wing-right.webp"
          alt=""
          width={704}
          height={768}
          decoding="async"
        />
      </div>
      <div className="world-stage__floor-fade" />
    </div>
  );
}
