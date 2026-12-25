"""Make every stored vector again, after EMBED_MODEL was changed. Vectors of two models cannot be compared, so old ones are useless.

The text of every piece is in the database, so nobody has to upload anything again. By default it only SHOWS what it would do:

  .venv/bin/python -m backend.scripts.reindex            # dry run: changes nothing, calls nothing
  .venv/bin/python -m backend.scripts.reindex --apply    # really does it (embedding calls cost money / quota)

Run it from the project root, with EMBED_MODEL already set to the new model and the server stopped.
Each document is replaced in one transaction: it has all its old vectors or all its new ones, never a mix. If some fail they are
listed and keep their old vectors; run those again with --document ID.
NOT for a new EMBED_DIM: that changes the size of the database column, which is a schema migration.
"""
import argparse
import asyncio
from typing import List, Optional

from backend.app.core import database
from backend.app.core.config import settings
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.models.db_models import Document, DocumentChunk


def stored_size(db) -> Optional[int]:
    """How many numbers the stored vectors have (None when there are none yet)."""
    row = db.query(DocumentChunk.embedding).filter(DocumentChunk.embedding.isnot(None)).first()
    return len(row[0]) if row else None


async def reindex(apply: bool = False, only: Optional[List[str]] = None) -> int:
    """0 = fine, 1 = some documents failed, 2 = refused."""
    db = database.SessionLocal()
    try:
        size = stored_size(db)
        if size is not None and size != settings.EMBED_DIM:
            print(f"Refused: the database holds {size}-number vectors but EMBED_DIM is {settings.EMBED_DIM}. That needs a schema migration.")
            return 2
        q = db.query(Document).filter(Document.chunk_count > 0, Document.status.in_(("ready", "failed")))
        if only:
            q = q.filter(Document.id.in_(only))
        docs = [(d.id, d.status, d.chunk_count) for d in q.order_by(Document.created_at).all()]
        ready = [d for d in docs if d[1] == "ready"]
        print(f"Database: {database.engine.dialect.name}. New model: {settings.EMBED_MODEL} ({settings.EMBED_DIM} numbers).")
        print(f"{len(ready)} ready document(s), {sum(d[2] for d in ready)} pieces to embed again.")
        if not apply:
            print("Dry run: nothing was changed. Add --apply to do it.")
            return 0
        failed = []
        for doc_id, status, _ in docs:
            pieces = db.query(DocumentChunk).filter(DocumentChunk.document_id == doc_id).order_by(DocumentChunk.position).all()
            try:
                if status == "failed":  # half-finished: forget its old vectors, so a later Retry makes all of them with the new model
                    vectors = [None] * len(pieces)
                else:
                    vectors = await embedder.embed_documents([p.text for p in pieces])
                for p, v in zip(pieces, vectors):
                    p.embedding = v
                db.commit()
            except EmbeddingError as e:
                db.rollback()
                failed.append(doc_id)
                print(f"  {doc_id}: failed ({e.reason}), old vectors kept")
        print(f"Done: {len(docs) - len(failed)} document(s) updated, {len(failed)} failed.")
        return 1 if failed else 0
    finally:
        db.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Make every stored vector again with the current EMBED_MODEL.")
    ap.add_argument("--apply", action="store_true", help="really do it (default: only show)")
    ap.add_argument("--document", action="append", help="only this document id (can be repeated)")
    a = ap.parse_args()
    raise SystemExit(asyncio.run(reindex(a.apply, a.document)))
