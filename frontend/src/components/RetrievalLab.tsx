import { useEffect, useMemo, useState } from "react";

interface MethodSummary {
  ndcg_at_k: number;
  mrr_at_k: number;
  direct_mrr_at_k: number;
  precision_at_k: number;
  pooled_recall_at_k: number;
  direct_evidence_at_1_count: number;
  direct_evidence_at_10_count: number;
}

interface QuestionMethodScore {
  ndcg_at_k: number;
  mrr_at_k: number;
  direct_mrr_at_k: number;
  top_1_grade: number;
  pooled_recall_at_k: number;
}

interface EvalQuestion {
  question_id: string;
  group_id?: string;
  category?: string;
  question: string;
  answerable: boolean;
  reference_answer?: string;
  methods: Record<string, QuestionMethodScore>;
}

interface SplitPayload {
  summary: {
    questions: number;
    answerable_questions_in_macro_averages: number;
    judged_pairs: number;
    interpretation: string;
    methods: Record<string, MethodSummary>;
  };
  latency_ms: Record<string, number | null>;
  questions: EvalQuestion[];
  execution_lock_sha256?: string;
}

interface EvalRunsPayload {
  heldout: SplitPayload;
  dev: SplitPayload;
}

const METHOD_ORDER = [
  { key: "bm25", label: "BM25" },
  { key: "dense", label: "Dense" },
  { key: "hybrid", label: "Hybrid RRF" },
  { key: "reranked_hybrid", label: "Reranked hybrid" },
];

type QuestionFilter = "all" | "answerable" | "missing" | "regressions";

export function RetrievalLab() {
  const [data, setData] = useState<EvalRunsPayload | null>(null);
  const [split, setSplit] = useState<"heldout" | "dev">("heldout");
  const [filter, setFilter] = useState<QuestionFilter>("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/eval/runs")
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load evaluation artifacts.");
        return res.json();
      })
      .then((payload: EvalRunsPayload) => {
        setData(payload);
        if (payload.heldout.questions.length > 0) {
          setSelectedId(payload.heldout.questions[0].question_id);
        }
      })
      .catch((err) => setError(err.message));
  }, []);

  const currentSplit = data ? data[split] : null;

  const filteredQuestions = useMemo(() => {
    if (!currentSplit) return [];
    return currentSplit.questions.filter((q) => {
      if (filter === "answerable") return q.answerable;
      if (filter === "missing") return !q.answerable;
      if (filter === "regressions") {
        if (!q.answerable) return false;
        const rr = q.methods.reranked_hybrid?.ndcg_at_k ?? 0;
        const hyb = q.methods.hybrid?.ndcg_at_k ?? 0;
        const bm = q.methods.bm25?.ndcg_at_k ?? 0;
        return rr < hyb - 0.001 || rr < bm - 0.001;
      }
      return true;
    });
  }, [currentSplit, filter]);

  useEffect(() => {
    if (!filteredQuestions.length) return;
    if (!filteredQuestions.some((q) => q.question_id === selectedId)) {
      setSelectedId(filteredQuestions[0].question_id);
    }
  }, [filteredQuestions, selectedId]);

  const selectedQuestion =
    filteredQuestions.find((q) => q.question_id === selectedId) ?? filteredQuestions[0] ?? null;

  const formatLatency = (ms: number | null | undefined) => {
    if (ms === null || ms === undefined) return "Not timed";
    if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
    return `${ms.toFixed(2)} ms`;
  };

  return (
    <main className="room-viewport">
      <div className="room-frame">
        <header className="room-header">
          <div className="room-title-group">
            <h1 className="room-title">Retrieval Lab</h1>
            <span className="room-meta tabular">
              {currentSplit
                ? `${currentSplit.summary.questions} questions, ${currentSplit.summary.judged_pairs} AI-reviewed pairs${
                    currentSplit.execution_lock_sha256
                      ? ` (lock ${currentSplit.execution_lock_sha256})`
                      : ""
                  }`
                : "Loading frozen artifacts..."}
            </span>
          </div>

          <div className="room-controls">
            <div className="segmented" role="group" aria-label="Evaluation split">
              <button
                type="button"
                className={`segmented__btn ${split === "heldout" ? "is-active" : ""}`}
                onClick={() => {
                  setSplit("heldout");
                  setFilter("all");
                }}
              >
                Reserved Holdout (16)
              </button>
              <button
                type="button"
                className={`segmented__btn ${split === "dev" ? "is-active" : ""}`}
                onClick={() => {
                  setSplit("dev");
                  setFilter("all");
                }}
              >
                Development Pool (20)
              </button>
            </div>
          </div>
        </header>

        {error && (
          <p className="study-error" role="alert">
            {error}
          </p>
        )}

        {currentSplit && (
          <div className="lab-body">
            <section className="lab-ledger" aria-label="Aggregate retrieval comparison">
              <div className="lab-table-row lab-table-row--head" role="row">
                <span>Method</span>
                <span>Quality</span>
                <span className="bench-num">nDCG@10</span>
                <span className="bench-num lab-col-hide-sm">Direct MRR</span>
                <span className="bench-num lab-col-hide-sm">Rank 1</span>
                <span className="bench-num lab-col-hide-sm">Recall@10</span>
                <span className="bench-num">Median CPU</span>
              </div>
              {METHOD_ORDER.map(({ key, label }) => {
                const m = currentSplit.summary.methods[key];
                if (!m) return null;
                const isLead =
                  (split === "heldout" && key === "bm25") ||
                  (split === "dev" && key === "reranked_hybrid");
                return (
                  <div className="lab-table-row" role="row" key={key}>
                    <span className="bench-method">{label}</span>
                    <div className="bench-bar-track" aria-hidden="true">
                      <div
                        className={`bench-bar-fill ${isLead ? "is-accent" : ""}`}
                        style={{ width: `${Math.round(m.ndcg_at_k * 100)}%` }}
                      />
                    </div>
                    <span className="bench-num">{m.ndcg_at_k.toFixed(3)}</span>
                    <span className="bench-num bench-num--soft lab-col-hide-sm">
                      {m.direct_mrr_at_k.toFixed(3)}
                    </span>
                    <span className="bench-num bench-num--soft lab-col-hide-sm">
                      {m.direct_evidence_at_1_count}/
                      {currentSplit.summary.answerable_questions_in_macro_averages}
                    </span>
                    <span className="bench-num bench-num--soft lab-col-hide-sm">
                      {m.pooled_recall_at_k.toFixed(3)}
                    </span>
                    <span className="bench-num bench-num--soft">
                      {formatLatency(currentSplit.latency_ms[key])}
                    </span>
                  </div>
                );
              })}
            </section>

            <section className="lab-explorer" aria-label="Per-question retrieval breakdown">
              <div className="lab-q-list-col">
                <div className="lab-filter-bar" role="group" aria-label="Filter questions">
                  {(
                    [
                      ["all", "All"],
                      ["answerable", "Answerable"],
                      ["regressions", "Reranker regressions"],
                      ["missing", "Missing detail"],
                    ] as [QuestionFilter, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`filter-chip ${filter === val ? "is-active" : ""}`}
                      onClick={() => setFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="lab-q-list">
                  {filteredQuestions.map((q) => {
                    const bm = q.methods.bm25?.ndcg_at_k ?? 0;
                    const rr = q.methods.reranked_hybrid?.ndcg_at_k ?? 0;
                    const regressed = q.answerable && rr < bm - 0.001;
                    return (
                      <button
                        key={q.question_id}
                        type="button"
                        className={`lab-q-item ${
                          selectedQuestion?.question_id === q.question_id ? "is-selected" : ""
                        }`}
                        onClick={() => setSelectedId(q.question_id)}
                      >
                        <div className="lab-q-item__top tabular">
                          <span className="lab-q-item__id">{q.question_id}</span>
                          <span>
                            {!q.answerable
                              ? "Missing detail"
                              : regressed
                              ? `BM25 ${bm.toFixed(2)} > RR ${rr.toFixed(2)}`
                              : `RR ${rr.toFixed(2)}`}
                          </span>
                        </div>
                        <span className="lab-q-item__text">{q.question}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lab-detail-col">
                {selectedQuestion ? (
                  <>
                    <div className="lab-detail-id tabular">
                      <span className="lab-q-item__id">{selectedQuestion.question_id}</span>
                      {selectedQuestion.category && <span>{selectedQuestion.category}</span>}
                      <span
                        className={`verdict-pill ${
                          selectedQuestion.answerable
                            ? "verdict-pill--pass"
                            : "verdict-pill--reject"
                        }`}
                      >
                        {selectedQuestion.answerable ? "Answerable in corpus" : "Missing detail"}
                      </span>
                    </div>

                    <h2 className="lab-detail-q">{selectedQuestion.question}</h2>

                    {selectedQuestion.reference_answer && (
                      <p className="lab-detail-ref">{selectedQuestion.reference_answer}</p>
                    )}

                    <div className="lab-pq-table" role="table" aria-label="Per-method scores">
                      <div className="lab-pq-row lab-pq-row--head" role="row">
                        <span>Method</span>
                        <span className="bench-num">nDCG@10</span>
                        <span className="bench-num">Direct MRR</span>
                        <span className="bench-num">Top-1 grade</span>
                        <span className="bench-num lab-col-hide-sm">Recall@10</span>
                      </div>
                      {METHOD_ORDER.map(({ key, label }) => {
                        const row = selectedQuestion.methods[key];
                        if (!row) return null;
                        return (
                          <div className="lab-pq-row" role="row" key={key}>
                            <span className="bench-method">{label}</span>
                            <span className="bench-num">
                              {selectedQuestion.answerable ? row.ndcg_at_k.toFixed(3) : "n/a"}
                            </span>
                            <span className="bench-num bench-num--soft">
                              {selectedQuestion.answerable
                                ? row.direct_mrr_at_k.toFixed(3)
                                : "n/a"}
                            </span>
                            <span className="bench-num">
                              <span
                                className={
                                  row.top_1_grade === 2
                                    ? "grade-line__pass"
                                    : row.top_1_grade === 0
                                    ? "grade-line__reject"
                                    : ""
                                }
                              >
                                Grade {row.top_1_grade}
                              </span>
                            </span>
                            <span className="bench-num bench-num--soft lab-col-hide-sm">
                              {selectedQuestion.answerable
                                ? row.pooled_recall_at_k.toFixed(3)
                                : "n/a"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="rail-empty">Select a question on the left to inspect rankings.</p>
                )}
              </div>
            </section>

            <footer className="lab-footer-note">{currentSplit.summary.interpretation}</footer>
          </div>
        )}
      </div>
    </main>
  );
}
