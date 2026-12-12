def test_health_and_auth_flow(client, user):
    assert client.get("/health").json()["database"] == "healthy"
    assert client.get("/api/auth/me", headers=user["headers"]).status_code == 200
    assert client.get("/api/conversations").status_code == 401


def test_users_cannot_see_each_others_chats(client, user, other_user, conv):
    h = other_user["headers"]
    assert client.get(f"/api/conversations/{conv['id']}", headers=h).status_code == 404
    assert client.get(f"/api/conversations/{conv['id']}/messages", headers=h).status_code == 404
    assert client.delete(f"/api/conversations/{conv['id']}", headers=h).status_code == 404
