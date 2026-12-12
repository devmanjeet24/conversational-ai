import json

from backend.app.llm.client import llm_client

SECRET = "AIzaSyFAKE-secret-key-in-a-provider-error https://internal.example/v1"


def _events(resp):
    out = []
    for line in resp.iter_lines():
        if line.startswith("data:"):
            out.append(json.loads(line[5:]))
    return out


def _send(client, user, conv, text="hello"):
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": text}) as r:
        return r.status_code, _events(r)


def test_a_normal_reply_streams_and_is_saved(client, user, conv, monkeypatch):
    async def fake(messages, temperature=0.7):
        for part in ["Hi ", "there"]:
            yield part
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    status, events = _send(client, user, conv)
    assert status == 200
    assert "".join(e["token"] for e in events if e["type"] == "token") == "Hi there"
    assert events[-1]["type"] == "done"
    msgs = client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()
    assert [(m["role"], m["content"]) for m in msgs] == [("user", "hello"), ("assistant", "Hi there")]


def test_provider_errors_never_reach_the_browser(client, user, conv, monkeypatch):
    async def boom(messages, temperature=0.7):
        raise RuntimeError(SECRET)
        yield  # pragma: no cover
    monkeypatch.setattr(llm_client, "astream_chat", boom)
    status, events = _send(client, user, conv)
    err = [e for e in events if e["type"] == "error"]
    assert err and "could not answer" in err[0]["error"]
    assert "AIza" not in json.dumps(events) and "internal.example" not in json.dumps(events)
    # a failed turn saves nothing, so the user can simply retry
    assert client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json() == []
