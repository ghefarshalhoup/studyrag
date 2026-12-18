import { useEffect, useState } from "react";
import { ArrowRight, FlaskConical } from "lucide-react";
import type { RoutePath } from "./TopNav";

interface MethodMetric {
  key: string;
  label: string;
  ndcg: number;
  directAt1: number;
  latencyMs: number;
  highlight?: boolean;
}

const DEFAULT_HELDOUT_ROWS: MethodMetric[] = [
  { key: "bm25", label: "BM25", ndcg: 0.812, directAt1: 9, latencyMs: 0.39, highlight: true },
  { key: "dense", label: "Dense", ndcg: 0.692, directAt1: 7, latencyMs: 13.08 },
  { key: "hybrid", label: "Hybrid RRF", ndcg: 0.804, directAt1: 7, latencyMs: 13.51 },
  {
    key: "reranked_hybrid",
    label: "Reranked hybrid",
    ndcg: 0.814,
    directAt1: 7,
    latencyMs: 3414.75,
  },
];

interface CoverPageProps {
  onNavigate: (path: RoutePath) => void;
}

export function CoverPage({ onNavigate }: CoverPageProps) {
  const [rows, setRows] = useState<MethodMetric[]>(DEFAULT_HELDOUT_ROWS);
  const [answerableCount, setAnswerableCount] = useState(12);
  const [judgedPairs, setJudgedPairs] = useState(323);

  useEffect(() => {
    let active = true;
    fetch("/api/eval/runs")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.heldout?.summary?.methods) return;
        const m = data.heldout.summary.methods;
        const lat = data.heldout.latency_ms || {};
        setAnswerableCount(data.heldout.summary.answerable_questions_in_macro_averages ?? 12);
        setJudgedPairs(data.heldout.summary.judged_pairs ?? 323);
        setRows([
          {
            key: "bm25",
            label: "BM25",
            ndcg: m.bm25.ndcg_at_k,
            directAt1: m.bm25.direct_evidence_at_1_count,
            latencyMs: lat.bm25 ?? 0.39,
            highlight: true,
          },
          {
            key: "dense",
            label: "Dense",
            ndcg: m.dense.ndcg_at_k,
            directAt1: m.dense.direct_evidence_at_1_count,
            latencyMs: lat.dense ?? 13.08,
          },
          {
            key: "hybrid",
            label: "Hybrid RRF",
            ndcg: m.hybrid.ndcg_at_k,
            directAt1: m.hybrid.direct_evidence_at_1_count,
            latencyMs: lat.hybrid ?? 13.51,
          },
          {
            key: "reranked_hybrid",
            label: "Reranked hybrid",
            ndcg: m.reranked_hybrid.ndcg_at_k,
            directAt1: m.reranked_hybrid.direct_evidence_at_1_count,
            latencyMs: lat.reranked_hybrid ?? 3414.75,
          },
        ]);
      })
      .catch(() => {
        /* Fallback retains exact frozen holdout JSON values */
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main id="cover-root" className="cover-page">
      <section id="hero-scroll-track" className="hero-track" aria-label="StudyRAG introduction">
        <div className="hero-sticky">
          <div className="hero-scrim" aria-hidden="true" />
          <div className="hero-frame">
            <div className="hero-beat-open">
              <h1 className="hero-title">
                Answers earned from
                <br />
                verified evidence.
              </h1>
              <p className="hero-subtext">
                A LangGraph document assistant with explicit relevance grading, deterministic
                abstention, and reproducible retrieval evaluation.
              </p>
              <div className="hero-actions">
                <a
                  href="/study"
                  className="sr-btn-primary"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate("/study");
                  }}
                >
                  <span>Open Study Room</span>
                  <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
                </a>
                <a
                  href="/lab"
                  className="sr-btn-quiet"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate("/lab");
                  }}
                >
                  <FlaskConical size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span>Open Retrieval Lab</span>
                </a>
              </div>
            </div>

            <div className="hero-beat-mid" aria-hidden="false">
              <h2 className="hero-mid-title">Rejected evidence stays rejected.</h2>
              <p className="hero-mid-copy">
                Every question passes through four explicit graph stages. When no retrieved passage
                clears relevance grading, StudyRAG abstains without calling the generator.
              </p>
              <div className="hero-mid-stages" aria-label="LangGraph workflow stages">
                <span className="hero-mid-stage">Rewrite</span>
                <span className="hero-mid-sep" aria-hidden="true">
                  /
                </span>
                <span className="hero-mid-stage">Retrieve top 4</span>
                <span className="hero-mid-sep" aria-hidden="true">
                  /
                </span>
                <span className="hero-mid-stage">Grade relevance</span>
                <span className="hero-mid-sep" aria-hidden="true">
                  /
                </span>
                <span className="hero-mid-stage">Answer or abstain</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="cover-section" aria-labelledby="holdout-finding-heading">
        <div className="cover-sheet">
          <div className="cover-split">
            <div>
              <h2 id="holdout-finding-heading" className="cover-heading">
                Added complexity did not clearly pay off.
              </h2>
              <p className="cover-lead">
                Cross-encoder reranking lifted development nDCG@10 from 0.788 to 0.844, yet nearly
                tied BM25 on the 16 reserved holdout questions while adding 3.4 seconds of CPU
                latency per query.
              </p>

              <div className="bench-table" role="table" aria-label="Final holdout retrieval metrics">
                <div className="bench-row bench-row--head" role="row">
                  <span role="columnheader">Method</span>
                  <span role="columnheader">Ranking quality</span>
                  <span role="columnheader" className="bench-num">
                    nDCG@10
                  </span>
                  <span role="columnheader" className="bench-num bench-col-top1">
                    Rank 1
                  </span>
                  <span role="columnheader" className="bench-num">
                    Median CPU
                  </span>
                </div>
                {rows.map((row) => (
                  <div className="bench-row" role="row" key={row.key}>
                    <span className="bench-method" role="cell">
                      {row.label}
                    </span>
                    <div className="bench-bar-track" role="cell" aria-hidden="true">
                      <div
                        className={`bench-bar-fill ${row.highlight ? "is-accent" : ""}`}
                        style={{ width: `${Math.round(row.ndcg * 100)}%` }}
                      />
                    </div>
                    <span className="bench-num" role="cell">
                      {row.ndcg.toFixed(3)}
                    </span>
                    <span className="bench-num bench-num--soft bench-col-top1" role="cell">
                      {row.directAt1}/{answerableCount}
                    </span>
                    <span className="bench-num bench-num--soft" role="cell">
                      {row.latencyMs >= 1000
                        ? `${(row.latencyMs / 1000).toFixed(2)} s`
                        : `${row.latencyMs.toFixed(2)} ms`}
                    </span>
                  </div>
                ))}
              </div>

              <p className="bench-footnote">
                Recorded on {answerableCount} answerable and 4 missing-detail reserved questions
                ({judgedPairs} AI-reviewed pooled pairs, same CPython tutorial corpus, one timed CPU
                pass per query).
              </p>
            </div>

            <div className="pathway-col">
              <div className="pathway-block">
                <h3 className="pathway-title">Study Room</h3>
                <p className="pathway-desc">
                  Upload PDF or DOCX readings, follow each LangGraph grading verdict live, inspect
                  accepted excerpts, or test deterministic abstention in Offline Demo mode.
                </p>
                <a
                  href="/study"
                  className="sr-btn-primary"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate("/study");
                  }}
                >
                  <span>Open Study Room</span>
                  <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
                </a>
              </div>

              <div className="pathway-block">
                <h3 className="pathway-title">Retrieval Lab</h3>
                <p className="pathway-desc">
                  Compare BM25, dense embeddings, reciprocal rank fusion, and cross-encoder
                  reranking across frozen development and reserved holdout splits.
                </p>
                <a
                  href="/lab"
                  className="sr-btn-quiet"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate("/lab");
                  }}
                >
                  <FlaskConical size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span>Open Retrieval Lab</span>
                </a>
              </div>
            </div>
          </div>

          <footer className="cover-footer">
            <span>StudyRAG by Ghefar Shalhoup (LangGraph, Starlette, reproducible holdout replay)</span>
            <span>All evaluation numbers read directly from committed run artifacts</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
