"""Pinning and archiving a chat."""


def _new(client, user, title):
    return client.post("/api/conversations", headers=user["headers"], json={"title": title}).json()["id"]


def _titles(client, user, **params):
    return [c["title"] for c in client.get("/api/conversations", headers=user["headers"], params=params).json()]


def test_a_pinned_chat_comes_first_and_unpinning_puts_it_back(client, user):
    old = _new(client, user, "old")
    _new(client, user, "new")
    assert _titles(client, user) == ["new", "old"]
    r = client.post(f"/api/conversations/{old}/pin", headers=user["headers"])
    assert r.json()["is_pinned"] is True and _titles(client, user) == ["old", "new"]
    assert client.post(f"/api/conversations/{old}/pin", headers=user["headers"]).json()["is_pinned"] is False


def test_an_archived_chat_leaves_the_list_keeps_its_data_and_comes_back(client, user):
    cid = _new(client, user, "keep me")
    assert client.post(f"/api/conversations/{cid}/archive", headers=user["headers"]).json()["is_archived"] is True
    assert _titles(client, user) == [] and _titles(client, user, archived=True) == ["keep me"]
    assert client.get(f"/api/conversations/{cid}", headers=user["headers"]).status_code == 200
    assert client.post(f"/api/conversations/{cid}/archive", headers=user["headers"]).json()["is_archived"] is False
    assert _titles(client, user) == ["keep me"]


def test_nobody_else_can_pin_or_archive_my_chat(client, user, other_user, conv):
    for action in ("pin", "archive"):
        url = f"/api/conversations/{conv['id']}/{action}"
        assert client.post(url, headers=other_user["headers"]).status_code == 404
        assert client.post(url).status_code == 401
    c = client.get(f"/api/conversations/{conv['id']}", headers=user["headers"]).json()
    assert c["is_pinned"] is False and c["is_archived"] is False
