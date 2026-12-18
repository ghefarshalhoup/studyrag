import { useCallback, useEffect, useState } from "react";
import { WorldStage } from "./components/WorldStage";
import { TopNav, type RoutePath } from "./components/TopNav";
import { CoverPage } from "./components/CoverPage";
import { StudyRoom } from "./components/StudyRoom";
import { RetrievalLab } from "./components/RetrievalLab";

function readRoute(): RoutePath {
  const path = window.location.pathname;
  if (path.startsWith("/study")) return "/study";
  if (path.startsWith("/lab")) return "/lab";
  return "/";
}

export function App() {
  const [route, setRoute] = useState<RoutePath>(readRoute);
  const [mode, setMode] = useState<"live" | "offline_demo">("offline_demo");

  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    fetch("/api/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.mode === "live" || data?.mode === "offline_demo") {
          setMode(data.mode);
        }
      })
      .catch(() => {});
  }, []);

  const navigate = useCallback((next: RoutePath) => {
    if (window.location.pathname !== next) {
      window.history.pushState({}, "", next);
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  return (
    <>
      <WorldStage mode={route === "/" ? "scroll" : "room"} />
      <TopNav currentPath={route} onNavigate={navigate} mode={mode} />
      {route === "/" && <CoverPage onNavigate={navigate} />}
      {route === "/study" && <StudyRoom onModeChange={setMode} />}
      {route === "/lab" && <RetrievalLab />}
    </>
  );
}
export default App;
