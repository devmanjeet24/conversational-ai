from backend.app.core.database import SessionLocal
from backend.app.models.db_models import Message


def _chat(client, user, title="t", archived=False):
    c = client.post("/api/conversations", headers=user["headers"], json={"title": title}).json()
    if archived:
        client.patch(f"/api/conversations/{c['id']}", headers=user["headers"], json={"is_archived": True})
    return c["id"]


def _say(conv_id, *texts):
    db = SessionLocal()
    try:
        for i, t in enumerate(texts):
            db.add(Message(conversation_id=conv_id, role="user" if i % 2 == 0 else "assistant", content=t, token_count=1))
        db.commit()
    finally:
        db.close()


def _search(client, user, q, **params):
    return client.get("/api/search", headers=user["headers"], params={"q": q, **params})


def test_finds_a_message_and_says_which_chat_it_is_in(client, user):
    cid = _chat(client, user, "Planning")
    _say(cid, "My manager Alice Johnson leads Project Falcon at Acme.", "Noted, Alice leads Falcon.")
    hits = _search(client, user, "falcon").json()
    assert len(hits) == 2
    assert {h["conversation_id"] for h in hits} == {cid}
    assert hits[0]["conversation_title"] == "Planning"
    assert all("alcon" in h["snippet"] for h in hits)
    assert {"message_id", "role", "created_at", "is_archived"} <= set(hits[0])


def test_search_is_case_insensitive_and_every_word_must_match(client, user):
    cid = _chat(client, user)
    _say(cid, "Deadline for Project Falcon is March 3", "Falcon uses FastAPI")
    assert len(_search(client, user, "FALCON deadline").json()) == 1
    assert _search(client, user, "falcon banana").json() == []


def test_only_my_own_messages_are_searched(client, user, other_user):
    _say(_chat(client, user), "the secret word is zebracorn")
    _say(_chat(client, other_user), "zebracorn belongs to the other user")
    mine = _search(client, user, "zebracorn").json()
    theirs = _search(client, other_user, "zebracorn").json()
    assert len(mine) == 1 and "secret word" in mine[0]["snippet"]
    assert len(theirs) == 1 and "other user" in theirs[0]["snippet"]


def test_wildcards_in_the_query_are_taken_literally(client, user):
    cid = _chat(client, user)
    _say(cid, "it costs 50% more", "it costs 50 apples", "snake_case name", "snakeXcase name")
    assert [h["snippet"] for h in _search(client, user, "50%").json()] == ["it costs 50% more"]
    assert [h["snippet"] for h in _search(client, user, "snake_case").json()] == ["snake_case name"]
    assert _search(client, user, "%%").json() == []  # nothing real to look for must not match everything


def test_archived_chats_are_searched_and_marked(client, user):
    _say(_chat(client, user, "old one", archived=True), "remember the pineapple plan")
    hits = _search(client, user, "pineapple").json()
    assert len(hits) == 1 and hits[0]["is_archived"] is True


def test_too_short_or_blank_queries_return_nothing(client, user):
    _say(_chat(client, user), "a b c d e f")
    assert _search(client, user, "a").json() == []
    assert _search(client, user, "   ").json() == []
    assert client.get("/api/search", headers=user["headers"]).status_code == 422          # q is required
    assert _search(client, user, "x" * 101).status_code == 422                            # and capped


def test_limit_and_newest_first(client, user):
    cid = _chat(client, user)
    _say(cid, *[f"needle number {i}" for i in range(30)])
    assert len(_search(client, user, "needle").json()) == 20          # default limit
    assert len(_search(client, user, "needle", limit=5).json()) == 5
    assert _search(client, user, "needle", limit=51).status_code == 422
    hits = _search(client, user, "needle", limit=3).json()
    assert [h["created_at"] for h in hits] == sorted((h["created_at"] for h in hits), reverse=True)


def test_snippet_is_short_one_line_and_centred_on_the_match(client, user):
    cid = _chat(client, user)
    _say(cid, ("lorem ipsum " * 60) + "\nthe TARGET word sits here\n\n" + ("dolor sit " * 60))
    snippet = _search(client, user, "target").json()[0]["snippet"]
    assert "TARGET" in snippet and "\n" not in snippet
    assert snippet.startswith("...") and snippet.endswith("...")
    assert len(snippet) < 220


def test_search_needs_login(client):
    assert client.get("/api/search", params={"q": "hello"}).status_code == 401
