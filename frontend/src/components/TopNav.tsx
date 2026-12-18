import { BookOpen, FlaskConical, Compass } from "lucide-react";

export type RoutePath = "/" | "/study" | "/lab";

interface TopNavProps {
  currentPath: RoutePath;
  onNavigate: (path: RoutePath) => void;
  mode: "live" | "offline_demo";
}

export function TopNav({ currentPath, onNavigate, mode }: TopNavProps) {
  return (
    <header className="top-nav" role="banner">
      <a
        href="/"
        className="top-nav__brand"
        onClick={(e) => {
          e.preventDefault();
          onNavigate("/");
        }}
      >
        <span className="top-nav__wordmark">StudyRAG</span>
      </a>

      <nav className="top-nav__links" aria-label="Primary navigation">
        <a
          href="/"
          className={`top-nav__link ${currentPath === "/" ? "is-active" : ""}`}
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/");
          }}
        >
          <Compass className="top-nav__icon" size={15} strokeWidth={1.6} aria-hidden="true" />
          <span className="top-nav__label-full">Overview</span>
          <span className="top-nav__label-short">Overview</span>
        </a>
        <a
          href="/study"
          className={`top-nav__link ${currentPath === "/study" ? "is-active" : ""}`}
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/study");
          }}
        >
          <BookOpen className="top-nav__icon" size={15} strokeWidth={1.6} aria-hidden="true" />
          <span className="top-nav__label-full">Study Room</span>
          <span className="top-nav__label-short">Study</span>
        </a>
        <a
          href="/lab"
          className={`top-nav__link ${currentPath === "/lab" ? "is-active" : ""}`}
          onClick={(e) => {
            e.preventDefault();
            onNavigate("/lab");
          }}
        >
          <FlaskConical className="top-nav__icon" size={15} strokeWidth={1.6} aria-hidden="true" />
          <span className="top-nav__label-full">Retrieval Lab</span>
          <span className="top-nav__label-short">Lab</span>
        </a>
      </nav>

      <div className="top-nav__status" title="Active execution mode">
        <span className={`top-nav__dot ${mode === "live" ? "is-live" : ""}`} />
        <span>{mode === "live" ? "Live OpenAI" : "Offline Demo"}</span>
      </div>
    </header>
  );
}
