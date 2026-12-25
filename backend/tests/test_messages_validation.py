import pytest


@pytest.mark.parametrize("content", ["", "   ", "\n\t \n"])
def test_blank_messages_are_rejected(client, user, conv, content):
    r = client.post(f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": content})
    assert r.status_code == 422
    assert client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json() == []


def test_oversized_message_is_rejected(client, user, conv):
    r = client.post(f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "a" * 32_001})
    assert r.status_code == 422
