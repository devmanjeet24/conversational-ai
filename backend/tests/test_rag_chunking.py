"""Knowledge base, piece 2: cutting a document into chunks."""
import re

import pytest

from backend.app.core.context_manager import count_tokens
from backend.app.core.rag import chunk_text, clean_text

SENT = "The quick brown fox jumps over the lazy dog near the river bank."  # one sentence


def _long(n_sentences, sep=" "):
    return sep.join(f"Sentence number {i} says something about topic {i}." for i in range(n_sentences))


def test_a_short_text_is_one_chunk_exactly_as_written():
    cs = chunk_text("Hello there. This is short.")
    assert [(c.position, c.text) for c in cs] == [(0, "Hello there. This is short.")]
    assert cs[0].token_count == count_tokens("Hello there. This is short.")


@pytest.mark.parametrize("empty", ["", "   ", "\n\n\n", None, "---", "!!! ... ???", "\x00\x01"])
def test_empty_or_symbol_only_text_gives_no_chunks(empty):
    assert chunk_text(empty) == []


def test_no_chunk_is_bigger_than_the_limit_and_positions_count_up():
    cs = chunk_text(_long(400), chunk_tokens=100, overlap=20)
    assert len(cs) > 5
    assert [c.position for c in cs] == list(range(len(cs)))
    assert all(c.token_count <= 100 for c in cs)
    assert all(c.token_count == count_tokens(c.text) for c in cs)  # the stored count is the real count


def test_chunks_are_about_the_target_size_not_tiny():
    cs = chunk_text(_long(600), chunk_tokens=200, overlap=30)
    assert all(c.token_count >= 120 for c in cs[:-1])  # full pieces; only the last may be short


def test_pieces_break_between_sentences_never_inside_one():
    cs = chunk_text(_long(300), chunk_tokens=100, overlap=20)
    for c in cs:
        assert c.text.startswith("Sentence number") and c.text.endswith(".")
        assert re.fullmatch(r"(Sentence number \d+ says something about topic \d+\.\s?)+", c.text)


def test_the_end_of_one_chunk_is_repeated_at_the_start_of_the_next():
    cs = chunk_text(_long(300), chunk_tokens=100, overlap=30)
    for a, b in zip(cs, cs[1:]):
        last_sentence = a.text.split(". ")[-1] if "\n" not in a.text else a.text.split("\n")[-1]
        assert last_sentence.rstrip(".") in b.text  # the border fact is whole in the next piece
        assert 0 < count_tokens(b.text[: b.text.find(last_sentence) + len(last_sentence)]) <= 30 + 20


def test_overlap_zero_means_no_repetition():
    cs = chunk_text(_long(200), chunk_tokens=100, overlap=0)
    seen = [s for c in cs for s in re.findall(r"Sentence number (\d+)", c.text)]
    assert len(seen) == len(set(seen)) == 200


def test_nothing_is_lost_every_sentence_lands_in_some_chunk():
    cs = chunk_text(_long(250), chunk_tokens=100, overlap=25)
    seen = {int(n) for c in cs for n in re.findall(r"Sentence number (\d+)", c.text)}
    assert seen == set(range(250))


def test_paragraph_ends_are_preferred_as_cut_points():
    para = " ".join(f"Para sentence {i} is here." for i in range(12))  # ~ 70 tokens
    text = "\n\n".join(para.replace("Para", f"P{k}") for k in range(10))
    cs = chunk_text(text, chunk_tokens=200, overlap=0)
    assert len(cs) >= 3
    for c in cs[:-1]:
        assert re.search(r"here\.$", c.text)  # every piece ends where a paragraph ended
    # a piece does not start in the middle of a paragraph
    assert all(re.match(r"P\d+ sentence 0 ", c.text) for c in cs)


def test_lists_and_resume_lines_are_kept_line_by_line():
    resume = "SKILLS\n" + "\n".join(f"- Skill {i}: Python" for i in range(120))
    cs = chunk_text(resume, chunk_tokens=80, overlap=15)
    assert len(cs) > 3
    for c in cs:
        for line in c.text.split("\n"):
            assert line == "SKILLS" or re.fullmatch(r"- Skill \d+: Python", line)  # no line is cut in half


def test_one_huge_unbroken_line_is_cut_by_words_and_still_fits():
    blob = " ".join(f"word{i}" for i in range(3000))  # no sentence end, no newline
    cs = chunk_text(blob, chunk_tokens=100, overlap=10)
    assert len(cs) > 10 and all(c.token_count <= 100 for c in cs)
    assert {int(n) for c in cs for n in re.findall(r"word(\d+)", c.text)} == set(range(3000))


def test_a_word_with_no_spaces_at_all_is_cut_by_characters():
    cs = chunk_text("A" * 30000, chunk_tokens=100, overlap=10)
    assert len(cs) > 2 and all(c.token_count <= 100 for c in cs)
    assert sum(c.text.count("A") for c in cs) >= 30000  # every character is kept


def test_hindi_and_other_scripts_split_at_their_sentence_ends():
    text = " ".join("मेरा नाम मंजीत है। मैं दिल्ली में रहता हूँ।" for _ in range(80))
    cs = chunk_text(text, chunk_tokens=100, overlap=20)
    assert len(cs) > 2 and all(c.text.endswith("।") for c in cs) and all(c.token_count <= 100 for c in cs)


def test_windows_line_endings_and_control_characters_are_cleaned():
    assert clean_text("a\r\nb\rc\x00d\x07e") == "a\nb\ncde"
    assert clean_text("one\n\n\n\n\ntwo   \nthree") == "one\n\ntwo\nthree"
    cs = chunk_text("Line one.\r\nLine two.\x00")
    assert cs[0].text == "Line one.\nLine two."


def test_the_same_text_always_gives_the_same_chunks():
    t = _long(200)
    assert [(c.position, c.text) for c in chunk_text(t, 100, 20)] == [(c.position, c.text) for c in chunk_text(t, 100, 20)]


def test_bad_settings_are_handled():
    with pytest.raises(ValueError):
        chunk_text("hello", chunk_tokens=5)
    # an overlap as big as the piece is reduced, so the text still moves forward and ends
    cs = chunk_text(_long(100), chunk_tokens=60, overlap=5000)
    assert cs and all(c.token_count <= 60 for c in cs)


def test_the_defaults_are_500_and_80():
    from backend.app.core.config import settings
    assert (settings.RAG_CHUNK_TOKENS, settings.RAG_CHUNK_OVERLAP) == (500, 80)
    cs = chunk_text(_long(1500))
    assert len(cs) > 2 and max(c.token_count for c in cs) <= 500


def test_a_big_document_is_chunked_quickly():
    import time
    t0 = time.time()
    cs = chunk_text(_long(6000))  # ~ 50k tokens
    assert len(cs) > 50 and time.time() - t0 < 5
