import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  CheckCircle2,
  FileText,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";

interface UploadedDoc {
  name: string;
  file_type: string;
  pages: number;
  chunks: number;
}

interface SourceItem {
  source: string;
  page: number | string;
  content: string;
}

interface AgentThought {
  step: string;
  content: string;
  metadata?: Record<string, unknown> | null;
}

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  sources?: SourceItem[];
  thoughts?: AgentThought[];
  abstained?: boolean;
}

interface StatusPayload {
  mode: "live" | "offline_demo";
  has_api_key: boolean;
  document_count: number;
  uploaded_files: UploadedDoc[];
  chat_history: ChatTurn[];
  current_sources: SourceItem[];
  agent_thoughts: AgentThought[];
  settings: {
    openai_chat_model: string;
    openai_embedding_model: string;
    chunk_size: number;
    chunk_overlap: number;
    memory_trim_n: number;
    max_file_size_mb: number;
  };
}

interface StudyRoomProps {
  onModeChange: (mode: "live" | "offline_demo") => void;
}

const DEMO_STARTERS = [
  {
    q: "What should I use for a FIFO queue?",
    tag: "Grounded citation",
  },
  {
    q: "How did BM25 compare to reranking on holdout?",
    tag: "Holdout findings",
  },
  {
    q: "How do I configure a Qdrant collection?",
    tag: "Deterministic abstention",
  },
];

const PIPELINE_STEPS = ["Query Analysis", "Retrieval", "Document Grading", "Generation"];

export function StudyRoom({ onModeChange }: StudyRoomProps) {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [question, setQuestion] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveAnswer, setLiveAnswer] = useState("");
  const [liveThoughts, setLiveThoughts] = useState<AgentThought[]>([]);
  const [railTab, setRailTab] = useState<"sources" | "trace">("sources");
  const [focusedSourceIdx, setFocusedSourceIdx] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      if (!res.ok) return;
      const data: StatusPayload = await res.json();
      setStatus(data);
      onModeChange(data.mode);
    } catch {
      setErrorMsg("Could not reach the StudyRAG API server.");
    }
  }, [onModeChange]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [status?.chat_history.length, liveAnswer, liveThoughts.length]);

  const switchMode = async (target: "live" | "offline_demo") => {
    setErrorMsg(null);
    const endpoint = target === "offline_demo" ? "/api/demo/activate" : "/api/mode/live";
    const res = await fetch(endpoint, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Unable to switch mode.");
      return;
    }
    setStatus(data);
    onModeChange(data.mode);
    setFocusedSourceIdx(null);
  };

  const uploadFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (!arr.length) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const form = new FormData();
      arr.forEach((f) => form.append("files", f));
      const res = await fetch("/api/documents", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Upload failed.");
      } else {
        await loadStatus();
      }
    } catch {
      setErrorMsg("Document upload failed. Verify the server is running.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const clearChat = async () => {
    setErrorMsg(null);
    const res = await fetch("/api/session/clear-chat", { method: "POST" });
    if (res.ok) setStatus(await res.json());
  };

  const clearAll = async () => {
    setErrorMsg(null);
    const res = await fetch("/api/session/clear-all", { method: "POST" });
    if (res.ok) setStatus(await res.json());
  };

  const submitQuestion = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q || streaming) return;
    if (!status || status.document_count === 0) {
      setErrorMsg("Upload a PDF or DOCX document first, or activate Offline Demo mode.");
      return;
    }

    setErrorMsg(null);
    setQuestion("");
    setStreaming(true);
    setLiveAnswer("");
    setLiveThoughts([]);
    setFocusedSourceIdx(null);

    // Optimistically append user message
    setStatus((prev) =>
      prev
        ? {
            ...prev,
            chat_history: [...prev.chat_history, { role: "user", content: q }],
          }
        : prev
    );

    try {
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "Request failed." }));
        setErrorMsg(err.error || "Failed to stream answer.");
        setStreaming(false);
        await loadStatus();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          let evType = "";
          let dataStr = "";
          for (const line of lines) {
            if (line.startsWith("event:")) evType = line.slice(6).trim();
            if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);

          if (evType === "thought") {
            setLiveThoughts((prev) => [...prev, payload as AgentThought]);
          } else if (evType === "token") {
            setLiveAnswer((prev) => prev + payload.token);
          } else if (evType === "done") {
            setStatus((prev) =>
              prev
                ? {
                    ...prev,
                    current_sources: payload.sources || [],
                    agent_thoughts: payload.thoughts || [],
                    chat_history: [
                      ...prev.chat_history,
                      {
                        role: "assistant",
                        content: payload.generation,
                        sources: payload.sources,
                        thoughts: payload.thoughts,
                        abstained: payload.abstained,
                      },
                    ],
                  }
                : prev
            );
            setLiveAnswer("");
            setLiveThoughts([]);
            if (payload.abstained) {
              setRailTab("trace");
            }
          } else if (evType === "error") {
            setErrorMsg(payload.error || "Agent execution failed.");
          }
        }
      }
    } catch {
      setErrorMsg("Connection interrupted while streaming response.");
    } finally {
      setStreaming(false);
    }
  };

  const activeSources = status?.current_sources ?? [];
  const activeThoughts = streaming ? liveThoughts : status?.agent_thoughts ?? [];
  const completedSteps = new Set(liveThoughts.map((t) => t.step));

  return (
    <main className="room-viewport">
      <div className="room-frame">
        <header className="room-header">
          <div className="room-title-group">
            <h1 className="room-title">Study Room</h1>
            <span className="room-meta tabular">
              {status
                ? `${status.uploaded_files.length} document${
                    status.uploaded_files.length === 1 ? "" : "s"
                  }, ${status.document_count} chunks indexed`
                : "Connecting..."}
            </span>
          </div>

          <div className="room-controls">
            <div className="segmented" role="group" aria-label="Execution mode">
              <button
                type="button"
                className={`segmented__btn ${status?.mode === "offline_demo" ? "is-active" : ""}`}
                onClick={() => switchMode("offline_demo")}
                disabled={streaming}
              >
                Offline Demo
              </button>
              <button
                type="button"
                className={`segmented__btn ${status?.mode === "live" ? "is-active" : ""}`}
                onClick={() => switchMode("live")}
                disabled={streaming || !status?.has_api_key}
                title={
                  status?.has_api_key
                    ? "Use live OpenAI chat and embeddings"
                    : "Set OPENAI_API_KEY in .env to enable Live OpenAI"
                }
              >
                Live OpenAI
              </button>
            </div>

            <button
              type="button"
              className="sr-btn-micro"
              onClick={clearChat}
              disabled={streaming || !status?.chat_history.length}
            >
              <RotateCcw size={13} strokeWidth={1.6} aria-hidden="true" />
              <span>Clear chat</span>
            </button>

            <button
              type="button"
              className="sr-btn-micro"
              onClick={clearAll}
              disabled={streaming || (!status?.chat_history.length && !status?.document_count)}
            >
              <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
              <span>Clear all</span>
            </button>
          </div>
        </header>

        <div className="study-grid">
          <section className="study-chat-col" aria-label="Document question and answer stream">
            {status?.mode === "offline_demo" && (
              <div className="study-banner">
                <span>
                  <strong>Offline Demo active:</strong> runs the real LangGraph workflow with a
                  scripted model and deterministic fake embeddings (no API calls).
                </span>
              </div>
            )}

            <div className="study-stream">
              {!status?.chat_history.length && !streaming ? (
                <div className="study-empty">
                  <h2 className="study-empty__heading">
                    {status?.document_count
                      ? "Ask against your loaded readings."
                      : "Load a document to begin."}
                  </h2>
                  <p className="study-empty__copy">
                    {status?.document_count
                      ? "Each question rewrites, retrieves top-4 chunks, grades every passage for relevance, and abstains cleanly when none qualify."
                      : "Upload a PDF or DOCX file in the right rail, or switch to Offline Demo to test grounded citations and deterministic abstention without API calls."}
                  </p>

                  {status?.mode === "offline_demo" && status.document_count > 0 && (
                    <div className="starter-list">
                      {DEMO_STARTERS.map((item) => (
                        <button
                          key={item.q}
                          type="button"
                          className="starter-item"
                          onClick={() => submitQuestion(item.q)}
                        >
                          <span>{item.q}</span>
                          <span className="starter-item__tag">{item.tag}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {status?.mode === "live" && status.document_count === 0 && (
                    <div style={{ marginTop: 22, display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="sr-btn-primary"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload size={15} strokeWidth={1.7} aria-hidden="true" />
                        <span>Upload PDF or DOCX</span>
                      </button>
                      <button
                        type="button"
                        className="sr-btn-quiet"
                        onClick={() => switchMode("offline_demo")}
                      >
                        <span>Load Offline Demo</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {status?.chat_history.map((turn, idx) => (
                    <article className="chat-turn" key={idx}>
                      {turn.role === "user" ? (
                        <>
                          <div className="chat-turn__role">
                            <span>Question</span>
                          </div>
                          <p className="chat-turn__q">{turn.content}</p>
                        </>
                      ) : (
                        <>
                          <div className="chat-turn__role">
                            <span>StudyRAG</span>
                            {turn.abstained ? (
                              <span className="verdict-pill verdict-pill--reject">
                                <ShieldAlert size={13} strokeWidth={1.7} aria-hidden="true" />
                                <span>Abstained (0 accepted sources)</span>
                              </span>
                            ) : (
                              <span className="verdict-pill verdict-pill--pass tabular">
                                <CheckCircle2 size={13} strokeWidth={1.7} aria-hidden="true" />
                                <span>
                                  Grounded ({turn.sources?.length ?? 0} accepted source
                                  {(turn.sources?.length ?? 0) === 1 ? "" : "s"})
                                </span>
                              </span>
                            )}
                          </div>
                          <p className={`chat-turn__a ${turn.abstained ? "is-abstained" : ""}`}>
                            {turn.content}
                          </p>
                          {turn.sources && turn.sources.length > 0 && (
                            <div className="citation-row">
                              {turn.sources.map((src, sIdx) => (
                                <button
                                  key={`${src.source}-${src.page}-${sIdx}`}
                                  type="button"
                                  className="citation-chip tabular"
                                  onClick={() => {
                                    setRailTab("sources");
                                    setFocusedSourceIdx(sIdx);
                                  }}
                                >
                                  <FileText size={12} strokeWidth={1.7} aria-hidden="true" />
                                  <span>
                                    {src.source}, p. {src.page}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </article>
                  ))}

                  {streaming && (
                    <article className="chat-turn" aria-live="polite">
                      <div className="chat-turn__role">
                        <span>StudyRAG</span>
                        <span>Running graph...</span>
                      </div>
                      <div className="live-steps">
                        {PIPELINE_STEPS.map((stepName, i) => {
                          const isDone = completedSteps.has(stepName);
                          const isActive =
                            !isDone &&
                            (i === 0 || completedSteps.has(PIPELINE_STEPS[i - 1]));
                          return (
                            <span
                              key={stepName}
                              className={`live-step ${
                                isDone ? "is-done" : isActive ? "is-active" : ""
                              }`}
                            >
                              {stepName}
                            </span>
                          );
                        })}
                      </div>
                      {liveAnswer && <p className="chat-turn__a">{liveAnswer}</p>}
                    </article>
                  )}
                  <div ref={streamEndRef} />
                </>
              )}
            </div>

            {errorMsg && (
              <p className="study-error" role="alert">
                {errorMsg}
              </p>
            )}

            <form
              className="study-composer"
              onSubmit={(e) => {
                e.preventDefault();
                submitQuestion();
              }}
            >
              <input
                type="text"
                className="study-input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question..."
                aria-label="Ask a question about your uploaded documents"
                disabled={streaming}
              />
              <button
                type="submit"
                className="sr-btn-primary"
                disabled={streaming || !question.trim()}
              >
                <span>Ask</span>
                <ArrowUp size={15} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </form>
          </section>

          <aside className="study-rail" aria-label="Document shelf and evidence inspector">
            <div className="rail-docs">
              <div className="rail-docs__top">
                <h2 className="rail-section-title">Loaded documents</h2>
                <span className="rail-count tabular">
                  {status ? `${status.document_count} chunks` : ""}
                </span>
              </div>

              <label
                className={`upload-drop ${dragging ? "is-drag" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (e.dataTransfer.files) uploadFiles(e.dataTransfer.files);
                }}
              >
                <span>{uploading ? "Indexing chunks..." : "Drop PDF or DOCX files here"}</span>
                <Upload size={15} strokeWidth={1.6} aria-hidden="true" />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx"
                  multiple
                  hidden
                  onChange={(e) => e.target.files && uploadFiles(e.target.files)}
                />
              </label>

              {status && status.uploaded_files.length > 0 && (
                <ul className="doc-list">
                  {status.uploaded_files.map((doc) => (
                    <li className="doc-item" key={doc.name}>
                      <span className="doc-item__name" title={doc.name}>
                        <FileText size={13} strokeWidth={1.6} aria-hidden="true" />
                        <span>{doc.name}</span>
                      </span>
                      <span className="tabular">
                        {doc.pages}p / {doc.chunks}c
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rail-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "sources"}
                className={`rail-tab ${railTab === "sources" ? "is-active" : ""}`}
                onClick={() => setRailTab("sources")}
              >
                Accepted sources ({activeSources.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === "trace"}
                className={`rail-tab ${railTab === "trace" ? "is-active" : ""}`}
                onClick={() => setRailTab("trace")}
              >
                Pipeline trace ({activeThoughts.length})
              </button>
            </div>

            <div className="rail-body" role="tabpanel">
              {railTab === "sources" ? (
                activeSources.length === 0 ? (
                  <p className="rail-empty">
                    {status?.chat_history.length
                      ? "Zero passages cleared relevance grading for the latest turn. Rejected chunks stay excluded from generation."
                      : "Accepted document excerpts appear here with filename and page provenance after you ask a question."}
                  </p>
                ) : (
                  activeSources.map((src, idx) => (
                    <div
                      key={`${src.source}-${src.page}-${idx}`}
                      className={`evidence-item ${focusedSourceIdx === idx ? "is-focused" : ""}`}
                    >
                      <div className="evidence-item__head">
                        <span>{src.source}</span>
                        <span className="evidence-item__page tabular">Page {src.page}</span>
                      </div>
                      <p className="evidence-item__text">{src.content}</p>
                    </div>
                  ))
                )
              ) : activeThoughts.length === 0 ? (
                <p className="rail-empty">
                  Query analysis, top-4 retrieval count, per-chunk relevance verdicts, and
                  generation or abstention logs appear here for each turn.
                </p>
              ) : (
                activeThoughts.map((thought, idx) => {
                  const lines = thought.content.split("\n");
                  const isGrading = thought.step === "Document Grading";
                  return (
                    <div className="evidence-item" key={`${thought.step}-${idx}`}>
                      <div className="evidence-item__head">
                        <span>{thought.step}</span>
                      </div>
                      {isGrading ? (
                        <div style={{ marginTop: 8 }}>
                          <p className="evidence-item__text" style={{ marginTop: 0 }}>
                            {lines[0]}
                          </p>
                          {lines.slice(1).map((line, lIdx) => {
                            const passed = line.endsWith(": Relevant");
                            const [label, verdict] = line.split(": ");
                            return (
                              <div className="grade-line" key={lIdx}>
                                <span>{label}</span>
                                <span
                                  className={passed ? "grade-line__pass" : "grade-line__reject"}
                                >
                                  {verdict || line}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="evidence-item__text">{thought.content}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {status?.settings && (
              <details className="settings-disclosure">
                <summary>Runtime configuration</summary>
                <div className="settings-grid tabular">
                  <div className="settings-kv">
                    Chat: <strong>{status.settings.openai_chat_model}</strong>
                  </div>
                  <div className="settings-kv">
                    Embed: <strong>{status.settings.openai_embedding_model}</strong>
                  </div>
                  <div className="settings-kv">
                    Chunk: <strong>{status.settings.chunk_size} chars</strong>
                  </div>
                  <div className="settings-kv">
                    Memory trim: <strong>{status.settings.memory_trim_n} turns</strong>
                  </div>
                </div>
              </details>
            )}
          </aside>
        </div>
      </div>
    </main>
  );
}
