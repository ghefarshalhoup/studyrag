# StudyRAG

**Ask questions about your own PDF and Word files. StudyRAG answers with the source beside it, and declines when the evidence isn't there.**

[![Tests](https://github.com/ghefarshalhoup/studyrag/actions/workflows/ci.yml/badge.svg)](https://github.com/ghefarshalhoup/studyrag/actions/workflows/ci.yml)

![StudyRAG answers a question about queues and shows the page and passage it used](docs/assets/ui-study-grounded.png)

## What I found

I compared four ways of finding the right passage. The most advanced one wasn't worth its cost.

| Method | Ranking quality (nDCG@10) | Best passage ranked first | Median time per question |
|---|---:|---:|---:|
| **BM25** (keyword search) | 0.812 | 9 of 12 | 0.39 ms |
| Dense (embeddings) | 0.692 | 7 of 12 | 13 ms |
| Hybrid (both) | 0.804 | 7 of 12 | 14 ms |
| Hybrid + reranker | 0.814 | 7 of 12 | 3,415 ms |

During development the reranker looked like a clear improvement, from 0.788 to 0.844. On questions I had set aside until the end, that lead over plain keyword search almost disappeared, and it cost about 3.4 seconds per question.

The final set is small: 12 answerable questions from one collection of documents, with relevance graded by AI. It shows that the gain didn't hold up here. It doesn't crown a winner. [Findings](evaluation/pilot/runs/heldout-metrics-v1/FINDINGS.md) · [Full report](evaluation/pilot/runs/heldout-metrics-v1/REPORT.md)

## The decision that shaped it

**Rejected evidence stays rejected.** An earlier version fell back to the rejected passages when none of them passed the relevance check, so it always had something to say. Now, if nothing passes, the answer model is never called and the app says it couldn't find the information.

The trade-off: when the relevance check is too strict, the app declines a question it could have answered. For a study tool, that is better than a confident answer with nothing behind it.

![StudyRAG declines a question and shows that all three passages were judged not relevant](docs/assets/ui-study-abstention.png)

## Try it without an API key

You need Python 3.13, plus Node 20 or newer for the web app.

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev-lock.txt

python examples/offline_agent_demo.py          # the real workflow with a scripted model
python -m evaluation.run_holdout --verify      # replays the final comparison from saved results
python -m pytest tests evaluation/pilot/test_dataset.py
```

To open the web app:

```bash
cd frontend && npm ci && npm run build && cd ..
python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
```

Go to `http://127.0.0.1:8000`. **Offline Demo** needs no key. To use real models, copy `.env.example` to `.env` and set `OPENAI_API_KEY`; your document text is then sent to OpenAI.

## How it works

```mermaid
flowchart LR
    Q[Question + history] --> A[Rewrite]
    A --> R[Find passages]
    D[PDF / DOCX] --> R
    R --> G{Relevant?}
    G -- yes --> W[Answer with sources]
    G -- none --> N[Decline]
```

| Where to look | What is there |
|---|---|
| [src/rag_agent.py](src/rag_agent.py) | The LangGraph workflow |
| [tests/test_agent.py](tests/test_agent.py) | Tests for the failures I fixed |
| [evaluation/](evaluation/pilot/README.md) | Questions, judgments and saved results |
| [frontend/](frontend/) and [api/](api/server.py) | React app and Starlette server |
| [docs/CASE_STUDY.md](docs/CASE_STUDY.md) | The longer story, with every limit |

Built with Python, LangGraph, LangChain, Starlette, React and TypeScript.

## Limits

- One user at a time, with documents held in memory. Scanned PDFs aren't supported.
- The app asks the model to cite its sources, but doesn't check automatically that each citation is right.
- The evaluation measures finding passages, not the quality of the final answers. The app itself uses the dense method; the other three run only in the evaluation.

## About

Made by [Ghefar Shalhoup](https://github.com/ghefarshalhoup). It began as a course project in the M.Sc. Artificial Intelligence at BTU Cottbus-Senftenberg.

I built it with AI coding assistants (Codex and Claude). AI also graded which passages were relevant; the [review notes](evaluation/pilot/heldout-judgments-v1/README.md) explain how.

Code: [MIT](LICENSE). The Python tutorial text used in the evaluation keeps its [own licence](evaluation/pilot/ATTRIBUTION.md).
