"""Tuning aid for the knowledge-base threshold. READ-ONLY: it changes nothing in the database.

For one person's finished documents it embeds each question you give it and prints the best-matching pieces WITH their scores,
without applying any threshold, so you can see which scores are real matches and which are noise.

  .venv/bin/python -m backend.scripts.rag_probe --email you@example.com \
      -q "what are my skills?" -q "which projects did I build?" -q "what is the capital of France?"

The scores printed are cosine similarity (1.0 = same meaning). The pieces' text is shown only in your terminal.
"""
import argparse
import asyncio

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.retrieval import search_chunks
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.models.db_models import Document, User


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("-q", "--question", action="append", required=True)
    ap.add_argument("--top", type=int, default=8)
    args = ap.parse_args()

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == args.email.strip().lower()).first()
        if not user:
            print("No such account.")
            return 1
        docs = db.query(Document).filter(Document.user_id == user.id, Document.status == "ready").all()
        print(f"{len(docs)} ready document(s): " + ", ".join(f"{d.filename} ({d.chunk_count} pieces)" for d in docs))
        print(f"Current settings: RAG_MIN_SCORE={settings.RAG_MIN_SCORE}  RAG_TOP_K={settings.RAG_TOP_K}\n")
        for q in args.question:
            print(f"QUESTION: {q}")
            try:
                vec = await embedder.embed_query(q)
            except EmbeddingError as e:
                print(f"  could not embed: {e.text}\n")
                continue
            for h in search_chunks(db, user.id, vec, args.top):
                mark = "KEPT   " if h.score >= settings.RAG_MIN_SCORE else "dropped"
                snippet = " ".join(h.text.split())[:90]
                print(f"  {h.score:.3f} {mark} {h.filename}#{h.position}: {snippet}")
            print()
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
