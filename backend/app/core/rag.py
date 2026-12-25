"""Knowledge base: cutting a document into pieces ("chunks") that can be searched by meaning.

Why cut at all? A search finds the piece that answers a question; one embedding for a whole 30-page file would be a blur of
everything. Why not cut at an exact size? A cut in the middle of a sentence loses its meaning, so pieces are made of whole
sentences/lines. Why overlap? A fact on the border of two pieces would otherwise be split in half and found by neither.

The rules, in order:
  1. The text is split into small "atoms": a sentence, or a line (so bullet lists, resumes and code work too).
  2. Atoms are packed one after another until a piece holds about `chunk_tokens` tokens. A paragraph end is preferred as the
     place to cut once a piece is at least 60% full.
  3. The next piece starts with the last whole atoms of the previous one, up to `overlap` tokens.
  4. One atom that is bigger than a whole piece (a huge unbroken line) is cut by words, and by characters if it has no spaces.
"""
import re
from dataclasses import dataclass
from typing import List, Optional, Tuple

from backend.app.core.config import settings
from backend.app.core.context_manager import count_tokens

PARAGRAPH_CUT_FROM = 0.6  # once a piece is this full, a paragraph end is a good place to cut it
_SENTENCE_END = re.compile(r"(?<=[.!?\u0964\u3002])\s+")  # also the Hindi danda and the CJK full stop
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


@dataclass
class Chunk:
    position: int  # 0, 1, 2 ... in document order
    text: str
    token_count: int


def clean_text(text: str) -> str:
    """Line endings unified, control characters dropped, blank-line runs shortened, trailing spaces removed."""
    text = _CONTROL.sub("", (text or "").replace("\r\n", "\n").replace("\r", "\n"))
    text = re.sub(r"[ \t]+\n", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _split_big(piece: str, limit: int) -> List[str]:
    """Cut one over-long atom into parts of at most `limit` tokens: by words, and by characters for a word with no spaces."""
    parts: List[str] = []
    cur: List[str] = []
    cur_tokens = 0
    for word in piece.split():
        n = count_tokens(word + " ")
        if n > limit:  # a single "word" (a long hash, base64, minified code) bigger than a whole piece
            if cur:
                parts.append(" ".join(cur))
                cur, cur_tokens = [], 0
            step = max(1, limit * 3)
            parts.extend(word[i:i + step] for i in range(0, len(word), step))
            continue
        if cur_tokens + n > limit and cur:
            parts.append(" ".join(cur))
            cur, cur_tokens = [], 0
        cur.append(word)
        cur_tokens += n
    if cur:
        parts.append(" ".join(cur))
    return parts


def _atoms(text: str, limit: int) -> List[Tuple[str, str, int]]:
    """(text, what follows it, tokens) for every sentence/line. "what follows" is a space, a newline or a blank line."""
    atoms: List[Tuple[str, str, int]] = []
    for para in re.split(r"\n\s*\n", text):
        lines = [ln.strip() for ln in para.split("\n") if ln.strip()]
        for li, line in enumerate(lines):
            sentences = [s.strip() for s in _SENTENCE_END.split(line) if s.strip()]
            for si, sent in enumerate(sentences):
                last_in_line = si == len(sentences) - 1
                last_in_para = last_in_line and li == len(lines) - 1
                sep = "\n\n" if last_in_para else "\n" if last_in_line else " "
                tokens = count_tokens(sent)
                if tokens > limit:
                    parts = _split_big(sent, limit)
                    for pi, part in enumerate(parts):
                        atoms.append((part, sep if pi == len(parts) - 1 else " ", count_tokens(part)))
                else:
                    atoms.append((sent, sep, tokens))
    return atoms


def chunk_text(text: str, chunk_tokens: Optional[int] = None, overlap: Optional[int] = None) -> List[Chunk]:
    """The text as a list of chunks of about `chunk_tokens` tokens (never more), each starting with up to `overlap` tokens
    repeated from the end of the one before. Empty or symbol-only text gives no chunks."""
    size = chunk_tokens or settings.RAG_CHUNK_TOKENS
    overlap = settings.RAG_CHUNK_OVERLAP if overlap is None else overlap
    if size < 20:
        raise ValueError("A chunk needs at least 20 tokens")
    overlap = max(0, min(overlap, size // 2))  # an overlap of half a piece or more would make little forward progress
    atoms = _atoms(clean_text(text), size)

    chunks: List[Chunk] = []
    cur: List[Tuple[str, str, int]] = []
    cur_tokens = 0
    fresh = 0  # atoms in `cur` that are new, i.e. not repeated from the previous chunk

    def emit() -> None:
        body = ""
        for i, (t, sep, _) in enumerate(cur):
            body += t + (sep if i < len(cur) - 1 else "")
        body = body.strip()
        if re.search(r"\w", body):  # a piece of only symbols or dashes is no use to a search
            chunks.append(Chunk(len(chunks), body, count_tokens(body)))

    for atom in atoms:
        text_a, _sep, n = atom
        too_big = cur_tokens + n > size
        if cur and fresh and (too_big or (cur_tokens >= size * PARAGRAPH_CUT_FROM and cur[-1][1] == "\n\n")):
            emit()
            tail: List[Tuple[str, str, int]] = []
            used = 0
            for a in reversed(cur):  # whole atoms from the end, as many as fit in the overlap
                if used + a[2] > overlap:
                    break
                tail.insert(0, a)
                used += a[2]
            if used + n > size:  # the repeated part and the next atom must still fit in one piece
                tail, used = [], 0
            cur, cur_tokens, fresh = tail, used, 0
        cur.append(atom)
        cur_tokens += n
        fresh += 1
    if cur and fresh:
        emit()
    return chunks
