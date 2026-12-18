"""Thin Starlette HTTP + SSE adapter wrapping StudyRAG's untouched core."""

from __future__ import annotations

import io
import json
import re
import statistics
from dataclasses import asdict
from pathlib import Path
from typing import Any, AsyncIterator

from langchain_core.documents import Document
from langchain_core.embeddings import DeterministicFakeEmbedding
from langchain_core.language_models.chat_models import SimpleChatModel
from langchain_core.messages import BaseMessage
from starlette.applications import Starlette
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from src.config import settings
from src.document_loader import process_uploaded_files
from src.memory import ConversationMemory
from src.rag_agent import RAGAgent
from src.vector_store import VectorStoreManager

ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIST = ROOT / "frontend" / "dist"
EVAL_RUNS_DIR = ROOT / "evaluation" / "pilot" / "runs"
EVAL_PILOT_DIR = ROOT / "evaluation" / "pilot"


class OfflineDemoChatModel(SimpleChatModel):
    """Deterministic local chat model exercising the real LangGraph RAGAgent offline.

    Follows the same contract as examples/offline_agent_demo.py:
    - Clearly labeled offline demo (not measured generation quality).
    - Exercises query rewriting, retrieval, explicit per-chunk grading, grounded
      citation generation, and deterministic abstention when evidence is rejected.
    """

    @property
    def _llm_type(self) -> str:
        return "studyrag-offline-demo"

    def _call(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: Any = None,
        **kwargs: Any,
    ) -> str:
        system_text = str(messages[0].content) if messages else ""
        human_text = str(messages[-1].content) if messages else ""
        low_sys = system_text.lower()
        low_human = human_text.lower()

        # 1. Query analysis step
        if "query analyzer" in low_sys:
            q = human_text.replace("Original question:", "").strip()
            if "fifo" in q.lower() or "queue" in q.lower():
                return "Which Python standard library data structure supports a FIFO queue?"
            if "bm25" in q.lower() or "rerank" in q.lower() or "holdout" in q.lower():
                return "How did BM25 compare to cross-encoder reranking on the reserved holdout?"
            if "abstain" in q.lower() or "reject" in q.lower():
                return "How does StudyRAG handle rejected evidence during generation?"
            return q

        # 2. Document relevance grading step
        if "relevance grader" in low_sys:
            q_part = ""
            d_part = ""
            if "Question:" in human_text and "Document content:" in human_text:
                parts = human_text.split("Document content:", 1)
                q_part = parts[0].replace("Question:", "").strip().lower()
                d_part = parts[1].lower()
            q_tokens = re.findall(r"[a-z0-9]+", q_part)
            d_tokens = set(re.findall(r"[a-z0-9]+", d_part))
            stop_words = {
                "what", "which", "when", "where", "does", "should", "about", "from",
                "with", "that", "this", "have", "into", "using", "your", "their",
                "would", "could", "there", "python", "document", "documents", "configure",
            }
            meaningful = [w for w in q_tokens if len(w) >= 4 and w not in stop_words]
            if not meaningful:
                return "no"
            hits = sum(1 for w in meaningful if w in d_tokens)
            return "yes" if hits >= 1 else "no"

        # 3. Grounded answer generation step (only reached if graded_documents is non-empty)
        if "fifo" in low_human or "queue" in low_human or "deque" in low_human:
            return (
                "Use collections.deque for a FIFO queue: it supports fast O(1) appends and "
                "pops from both ends, avoiding the O(n) left-shift cost of a standard Python list "
                "[demo-notes.pdf, Page 1]."
            )
        if "bm25" in low_human or "rerank" in low_human or "holdout" in low_human:
            return (
                "On the 12 answerable reserved holdout questions, BM25 achieved 0.812 nDCG@10 "
                "and placed direct evidence first on 9/12 questions in 0.39 ms median CPU time, "
                "while cross-encoder reranked hybrid reached 0.814 nDCG@10 (7/12 at rank 1) at "
                "3,414.75 ms per query [studyrag-brief.pdf, Page 2]."
            )
        if "abstain" in low_human or "reject" in low_human or "evidence" in low_human:
            return (
                "StudyRAG enforces explicit evidence gating: chunks marked not relevant during "
                "Document Grading are never reintroduced. When zero chunks survive grading, the "
                "generation node returns a deterministic abstention without invoking the chat model "
                "[studyrag-brief.pdf, Page 1]."
            )

        # Generic grounded fallback quoting the first accepted snippet in system context
        snippet = ""
        if "Document Context:" in system_text:
            ctx = system_text.split("Document Context:", 1)[1].strip()
            snippet = ctx.splitlines()[0] if ctx else ""
        return (
            f"Based on the accepted document context ({snippet[:120]}), the uploaded notes "
            "directly address this topic. Inspect the Sources panel for the exact graded excerpts."
        )


DEMO_DOCUMENTS = [
    Document(
        page_content=(
            "Use collections.deque for a FIFO queue in Python; it supports fast O(1) appends "
            "and pops from both ends, whereas popping from the start of a list requires shifting "
            "all remaining elements in O(n) time."
        ),
        metadata={"source": "demo-notes.pdf", "page": 1, "total_pages": 1, "file_type": "pdf"},
    ),
    Document(
        page_content=(
            "StudyRAG uses a linear four-stage LangGraph workflow: Query Analysis, top-4 Retrieval, "
            "per-chunk Document Grading, and Grounded Generation. Rejected evidence stays rejected; "
            "if no chunks pass grading, StudyRAG returns a deterministic abstention without a model call."
        ),
        metadata={"source": "studyrag-brief.pdf", "page": 1, "total_pages": 2, "file_type": "pdf"},
    ),
    Document(
        page_content=(
            "Final holdout evaluation across 16 reserved questions (12 answerable, 4 missing-detail): "
            "BM25 reached 0.812 nDCG@10 (9/12 direct evidence first, 0.39 ms median CPU time), "
            "Dense reached 0.692 (13.08 ms), Hybrid RRF reached 0.804 (13.51 ms), and Cross-Encoder "
            "Reranked Hybrid reached 0.814 (7/12 direct evidence first, 3,414.75 ms median CPU time)."
        ),
        metadata={"source": "studyrag-brief.pdf", "page": 2, "total_pages": 2, "file_type": "pdf"},
    ),
]


class AppSession:
    """In-memory single-user session mirroring app.py's Streamlit session state."""

    def __init__(self) -> None:
        self.has_api_key = bool(settings.openai_api_key.strip())
        self.mode: str = "live" if self.has_api_key else "offline_demo"
        self.uploaded_files: list[dict[str, Any]] = []
        self.chat_history: list[dict[str, Any]] = []
        self.current_sources: list[dict[str, Any]] = []
        self.agent_thoughts: list[dict[str, Any]] = []
        self.vector_store: VectorStoreManager
        self.memory: ConversationMemory
        self.agent: RAGAgent

        if self.mode == "live":
            self._init_live()
        else:
            self._init_offline_demo()

    def _init_memory(self) -> ConversationMemory:
        mem = ConversationMemory()
        mem.set_system_message(
            "You are StudyRAG, a helpful study assistant. Help users understand "
            "their uploaded documents by answering questions accurately and citing sources."
        )
        return mem

    def _init_live(self) -> None:
        self.mode = "live"
        self.vector_store = VectorStoreManager()
        self.memory = self._init_memory()
        self.agent = RAGAgent(vector_store=self.vector_store, memory=self.memory)
        self.uploaded_files = []
        self.chat_history = []
        self.current_sources = []
        self.agent_thoughts = []

    def _init_offline_demo(self) -> None:
        self.mode = "offline_demo"
        self.vector_store = VectorStoreManager(embeddings=DeterministicFakeEmbedding(size=32))
        self.memory = self._init_memory()
        self.agent = RAGAgent(
            vector_store=self.vector_store,
            memory=self.memory,
            llm=OfflineDemoChatModel(),
        )
        self.vector_store.add_documents(list(DEMO_DOCUMENTS))
        self.uploaded_files = [
            {"name": "demo-notes.pdf", "file_type": "pdf", "pages": 1, "chunks": 1},
            {"name": "studyrag-brief.pdf", "file_type": "pdf", "pages": 2, "chunks": 2},
        ]
        self.chat_history = []
        self.current_sources = []
        self.agent_thoughts = []


session = AppSession()


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    if not path.exists():
        return rows
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def _build_eval_payload() -> dict[str, Any]:
    heldout_summary = json.loads(
        (EVAL_RUNS_DIR / "heldout-metrics-v1" / "summary.json").read_text(encoding="utf-8")
    )
    heldout_pq = json.loads(
        (EVAL_RUNS_DIR / "heldout-metrics-v1" / "per_question.json").read_text(encoding="utf-8")
    )
    heldout_run = json.loads(
        (EVAL_RUNS_DIR / "heldout-final-v1" / "run.json").read_text(encoding="utf-8")
    )
    heldout_questions = {
        q["question_id"]: {
            "question_id": q["question_id"],
            "group_id": q.get("group_id", ""),
            "category": q.get("category", ""),
            "question": q["question"],
            "answerable": q["answerable"],
            "reference_answer": q.get("reference_answer", ""),
        }
        for q in _load_jsonl(EVAL_PILOT_DIR / "heldout-v1" / "questions.jsonl")
    }

    timings = heldout_run.get("timings", [])
    heldout_latency = {
        "bm25": round(statistics.median(r["bm25_ms"] for r in timings), 2) if timings else 0.39,
        "dense": round(statistics.median(r["dense_ms"] for r in timings), 2) if timings else 13.08,
        "hybrid": round(statistics.median(r["hybrid_ms"] for r in timings), 2) if timings else 13.51,
        "reranked_hybrid": (
            round(statistics.median(r["reranked_total_ms"] for r in timings), 2)
            if timings
            else 3414.75
        ),
    }

    dev_summary = json.loads(
        (EVAL_RUNS_DIR / "reranker-metrics-v1" / "summary.json").read_text(encoding="utf-8")
    )
    dev_pq = json.loads(
        (EVAL_RUNS_DIR / "reranker-metrics-v1" / "per_question.json").read_text(encoding="utf-8")
    )
    dev_questions = {
        q["question_id"]: {
            "question_id": q["question_id"],
            "group_id": q.get("group_id", ""),
            "category": q.get("category", ""),
            "question": q["question"],
            "answerable": q["answerable"],
            "reference_answer": q.get("reference_answer", ""),
        }
        for q in _load_jsonl(EVAL_PILOT_DIR / "questions.jsonl")
    }

    def group_per_question(
        pq_rows: list[dict[str, Any]], q_map: dict[str, dict[str, Any]]
    ) -> list[dict[str, Any]]:
        grouped: dict[str, dict[str, Any]] = {}
        for row in pq_rows:
            qid = row["question_id"]
            if qid not in grouped:
                meta = q_map.get(qid, {"question_id": qid, "question": qid, "answerable": row["answerable"]})
                grouped[qid] = {**meta, "methods": {}}
            grouped[qid]["methods"][row["method"]] = {
                "ndcg_at_k": row["ndcg_at_k"],
                "mrr_at_k": row["mrr_at_k"],
                "direct_mrr_at_k": row["direct_mrr_at_k"],
                "top_1_grade": row["top_1_grade"],
                "pooled_recall_at_k": row["pooled_recall_at_k"],
            }
        return list(grouped.values())

    return {
        "heldout": {
            "summary": heldout_summary,
            "latency_ms": heldout_latency,
            "questions": group_per_question(heldout_pq, heldout_questions),
            "executed_at_utc": heldout_run.get("executed_at_utc"),
            "execution_lock_sha256": heldout_run.get("execution_lock_sha256", "")[:12],
        },
        "dev": {
            "summary": dev_summary,
            "latency_ms": {
                "bm25": None,
                "dense": None,
                "hybrid": None,
                "reranked_hybrid": round(dev_summary.get("median_rerank_ms", 3081.44), 2),
            },
            "questions": group_per_question(dev_pq, dev_questions),
        },
    }


EVAL_CACHE: dict[str, Any] | None = None


async def api_status(request: Request) -> JSONResponse:
    return JSONResponse(
        {
            "mode": session.mode,
            "has_api_key": session.has_api_key,
            "document_count": session.vector_store.document_count,
            "uploaded_files": session.uploaded_files,
            "chat_history": session.chat_history,
            "current_sources": session.current_sources,
            "agent_thoughts": session.agent_thoughts,
            "settings": {
                "openai_chat_model": settings.openai_chat_model,
                "openai_embedding_model": settings.openai_embedding_model,
                "chunk_size": settings.chunk_size,
                "chunk_overlap": settings.chunk_overlap,
                "memory_trim_n": settings.memory_trim_n,
                "max_file_size_mb": settings.max_file_size_mb,
            },
        }
    )


async def api_activate_demo(request: Request) -> JSONResponse:
    session._init_offline_demo()
    return await api_status(request)


async def api_activate_live(request: Request) -> JSONResponse:
    if not session.has_api_key:
        return JSONResponse(
            {"error": "OPENAI_API_KEY is not configured in .env. Stay in Offline Demo mode or set OPENAI_API_KEY."},
            status_code=400,
        )
    session._init_live()
    return await api_status(request)


async def api_upload_documents(request: Request) -> JSONResponse:
    form = await request.form()
    files = form.getlist("files")
    if not files:
        return JSONResponse({"error": "No PDF or DOCX files were provided."}, status_code=400)

    to_process: list[tuple[io.BytesIO, str]] = []
    existing_names = {f["name"] for f in session.uploaded_files}

    for upload in files:
        filename = getattr(upload, "filename", "") or ""
        ext = Path(filename).suffix.lower()
        if ext not in {".pdf", ".docx"}:
            return JSONResponse(
                {"error": f"Unsupported file '{filename}'. Upload PDF or DOCX documents only."},
                status_code=400,
            )
        if filename in existing_names:
            continue
        raw = await upload.read()
        if len(raw) > settings.max_file_size_mb * 1024 * 1024:
            return JSONResponse(
                {"error": f"File '{filename}' exceeds the {settings.max_file_size_mb} MB limit."},
                status_code=400,
            )
        to_process.append((io.BytesIO(raw), filename))

    if not to_process:
        return await api_status(request)

    try:
        chunks = process_uploaded_files(to_process)
        added = session.vector_store.add_documents(chunks)
    except Exception as exc:
        return JSONResponse({"error": f"Failed to process documents: {exc}"}, status_code=500)

    by_file: dict[str, dict[str, Any]] = {}
    for doc in chunks:
        src = doc.metadata.get("source", "Unknown")
        if src not in by_file:
            by_file[src] = {
                "name": src,
                "file_type": doc.metadata.get("file_type", "pdf"),
                "pages": doc.metadata.get("total_pages", 1),
                "chunks": 0,
            }
        by_file[src]["chunks"] += 1

    session.uploaded_files.extend(by_file.values())
    return JSONResponse(
        {
            "added_chunks": added,
            "uploaded_files": session.uploaded_files,
            "document_count": session.vector_store.document_count,
        }
    )


async def api_chat_stream(request: Request) -> StreamingResponse | JSONResponse:
    body = await request.json()
    question = str(body.get("question", "")).strip()
    if not question:
        return JSONResponse({"error": "Question cannot be empty."}, status_code=400)
    if session.vector_store.is_empty:
        return JSONResponse(
            {"error": "No documents loaded yet. Upload a PDF or DOCX file, or load the Offline Demo."},
            status_code=400,
        )

    async def event_generator() -> AsyncIterator[str]:
        session.chat_history.append({"role": "user", "content": question})
        turn_thoughts: list[dict[str, Any]] = []
        sources: list[dict[str, Any]] = []
        generation = ""

        try:
            async for event in session.agent.astream(question):
                if "thought" in event:
                    thought_dict = asdict(event["thought"])
                    turn_thoughts.append(thought_dict)
                    yield f"event: thought\ndata: {json.dumps(thought_dict)}\n\n"
                if "token" in event:
                    yield f"event: token\ndata: {json.dumps({'token': event['token']})}\n\n"
                if event.get("done"):
                    sources = event.get("sources", [])
                    generation = event.get("generation", "")
                    abstained = len(sources) == 0
                    session.current_sources = sources
                    session.agent_thoughts = turn_thoughts
                    session.chat_history.append(
                        {
                            "role": "assistant",
                            "content": generation,
                            "sources": sources,
                            "thoughts": turn_thoughts,
                            "abstained": abstained,
                        }
                    )
                    done_payload = {
                        "generation": generation,
                        "sources": sources,
                        "thoughts": turn_thoughts,
                        "abstained": abstained,
                    }
                    yield f"event: done\ndata: {json.dumps(done_payload)}\n\n"
        except Exception as exc:
            yield f"event: error\ndata: {json.dumps({'error': str(exc)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


async def api_clear_chat(request: Request) -> JSONResponse:
    session.memory.clear()
    session.chat_history = []
    session.current_sources = []
    session.agent_thoughts = []
    return await api_status(request)


async def api_clear_all(request: Request) -> JSONResponse:
    session.memory.clear_all()
    session.memory.set_system_message(
        "You are StudyRAG, a helpful study assistant. Help users understand "
        "their uploaded documents by answering questions accurately and citing sources."
    )
    session.vector_store.clear()
    session.uploaded_files = []
    session.chat_history = []
    session.current_sources = []
    session.agent_thoughts = []
    return await api_status(request)


async def api_eval_runs(request: Request) -> JSONResponse:
    global EVAL_CACHE
    if EVAL_CACHE is None:
        EVAL_CACHE = _build_eval_payload()
    return JSONResponse(EVAL_CACHE)


async def spa_fallback(request: Request) -> FileResponse | JSONResponse:
    index_file = FRONTEND_DIST / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return JSONResponse(
        {"status": "api_ready", "message": "Frontend not built yet. Run npm run build in frontend/."},
        status_code=200,
    )


routes: list[Any] = [
    Route("/api/status", api_status, methods=["GET"]),
    Route("/api/demo/activate", api_activate_demo, methods=["POST"]),
    Route("/api/mode/live", api_activate_live, methods=["POST"]),
    Route("/api/documents", api_upload_documents, methods=["POST"]),
    Route("/api/chat/stream", api_chat_stream, methods=["POST"]),
    Route("/api/session/clear-chat", api_clear_chat, methods=["POST"]),
    Route("/api/session/clear-all", api_clear_all, methods=["POST"]),
    Route("/api/eval/runs", api_eval_runs, methods=["GET"]),
]

if FRONTEND_DIST.exists():
    for subdir in ("assets", "stage"):
        sub_path = FRONTEND_DIST / subdir
        if sub_path.exists():
            routes.append(Mount(f"/{subdir}", app=StaticFiles(directory=sub_path), name=subdir))

routes.extend(
    [
        Route("/", spa_fallback, methods=["GET"]),
        Route("/study", spa_fallback, methods=["GET"]),
        Route("/lab", spa_fallback, methods=["GET"]),
        Route("/{path:path}", spa_fallback, methods=["GET"]),
    ]
)

app = Starlette(routes=routes)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8000"],
    allow_methods=["*"],
    allow_headers=["*"],
)
