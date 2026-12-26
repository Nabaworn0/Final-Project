"""Part 6: rubric versions and AI settings (admin)."""

import pytest

from app.routers import admin
from app.schemas import OllamaModel
from tests.conftest import ADMIN, INSTRUCTOR, STUDENT, as_user

TYPHOON = "scb10x/typhoon2.5-qwen3-4b"


def _copy(rubric: dict) -> dict:
    return {"name": rubric["name"], "criteria": [
        {"section": c["section"], "form": c["form"], "title": c["title"],
         "items": [{"title": i["title"], "max_score": i["max_score"]} for i in c["items"]]}
        for c in rubric["criteria"]]}


@pytest.fixture
def original(client):
    active = client.get("/api/v1/rubrics/active", headers=as_user(ADMIN)).json()
    yield active
    client.post(f"/api/v1/rubrics/{active['id']}/activate", headers=as_user(ADMIN))  # leave it as it was


def test_new_rubric_version(client, original):
    assert client.get("/api/v1/rubrics", headers=as_user(INSTRUCTOR)).status_code == 403
    body = _copy(original)
    body["criteria"][0]["items"][0]["max_score"] += 1
    r = client.post("/api/v1/rubrics", json=body, headers=as_user(ADMIN))
    assert r.status_code == 422 and "100" in r.json()["detail"]
    body["criteria"][0]["items"][0]["max_score"] -= 1.3
    assert client.post("/api/v1/rubrics", json=body, headers=as_user(ADMIN)).status_code == 422  # not a 0.5 step

    # move one mark from point 1 to a new item at the end of point 12, rename a point
    body = _copy(original)
    body["criteria"][0]["items"][0]["max_score"] -= 1
    body["criteria"][11]["items"].append({"title": "ข้อใหม่", "max_score": 1})
    body["criteria"][1]["title"] = "การนำเข้าสู่บทเรียน (แก้ไข)"
    r = client.post("/api/v1/rubrics", json=body, headers=as_user(ADMIN))
    assert r.status_code == 201
    new = r.json()
    assert new["version"] > original["version"]
    assert new["criteria"][0]["max_score"] == original["criteria"][0]["max_score"] - 1
    assert new["criteria"][11]["items"][-1]["code"] == f"12.{len(original['criteria'][11]['items']) + 1}"
    listed = {x["id"]: x for x in client.get("/api/v1/rubrics", headers=as_user(ADMIN)).json()}
    assert listed[new["id"]]["is_active"] is False and listed[new["id"]]["item_count"] == 66
    assert listed[new["id"]]["total"] == 100

    # activate: new evaluations use it; the old version stays readable and cannot be deleted while active
    assert client.delete(f"/api/v1/rubrics/{original['id']}", headers=as_user(ADMIN)).status_code == 409
    client.post(f"/api/v1/rubrics/{new['id']}/activate", headers=as_user(ADMIN))
    assert client.get("/api/v1/rubrics/active", headers=as_user(STUDENT)).json()["id"] == new["id"]
    assert client.get(f"/api/v1/rubrics/{original['id']}", headers=as_user(STUDENT)).status_code == 200
    assert client.delete(f"/api/v1/rubrics/{new['id']}", headers=as_user(ADMIN)).status_code == 409  # active now
    client.post(f"/api/v1/rubrics/{original['id']}/activate", headers=as_user(ADMIN))
    assert client.delete(f"/api/v1/rubrics/{new['id']}", headers=as_user(ADMIN)).status_code == 204


def test_phrases_of_the_form(client, original):
    board = original["criteria"][5]
    assert "เขียนตัวเล็กไป" in board["phrases"]["improve"]
    assert all(c["phrases"][tone] for c in original["criteria"] for tone in ("good", "fair", "improve"))

    # a copy takes them along, and they can change on a version in use
    body = _copy(original)
    body["criteria"][5]["phrases"] = board["phrases"]
    copy = client.post("/api/v1/rubrics", json=body, headers=as_user(ADMIN)).json()
    assert copy["criteria"][5]["phrases"] == board["phrases"] and copy["criteria"][0]["phrases"]["good"] == []
    url = f"/api/v1/rubrics/{original['id']}/criteria/6/phrases"
    new = {"good": ["  เขียน   สวย "], "fair": ["เขียน สวย", "พอใช้"], "improve": []}
    assert client.put(url, json=new, headers=as_user(INSTRUCTOR)).status_code == 403
    assert client.put(url, json={"good": [" "]}, headers=as_user(ADMIN)).status_code == 422
    saved = client.put(url, json=new, headers=as_user(ADMIN)).json()["criteria"][5]["phrases"]
    assert saved == {"good": ["เขียน สวย"], "fair": ["พอใช้"], "improve": []}
    assert client.put(url.replace("/6/", "/99/"), json=new, headers=as_user(ADMIN)).status_code == 404
    client.put(url, json=board["phrases"], headers=as_user(ADMIN))
    client.delete(f"/api/v1/rubrics/{copy['id']}", headers=as_user(ADMIN))


def test_ai_settings(client, monkeypatch):
    monkeypatch.setattr(admin, "ollama_models", lambda: [OllamaModel(name=f"{TYPHOON}:latest", size_gb=2.5),
                                                        OllamaModel(name="qwen3:4b", size_gb=2.5)])
    monkeypatch.setattr(admin, "worker_alive", lambda: True)
    assert client.get("/api/v1/admin/ai", headers=as_user(INSTRUCTOR)).status_code == 403
    state = client.get("/api/v1/admin/ai", headers=as_user(ADMIN)).json()
    assert state["ollama_ok"] and state["worker_ok"] and set(state["jobs"]) >= {"queued", "done", "failed"}
    assert state["defaults"] == {"llm_model": TYPHOON, "max_video_minutes": 70}

    url = "/api/v1/admin/ai/settings"
    assert client.put(url, json={"llm_model": "nope:1b", "max_video_minutes": 60}, headers=as_user(ADMIN)).status_code == 422
    assert client.put(url, json={"llm_model": TYPHOON, "max_video_minutes": 5}, headers=as_user(ADMIN)).status_code == 422
    saved = client.put(url, json={"llm_model": "qwen3:4b", "max_video_minutes": 90}, headers=as_user(ADMIN))
    assert saved.status_code == 200 and saved.json() == {"llm_model": "qwen3:4b", "max_video_minutes": 90}
    assert client.get("/api/v1/admin/ai", headers=as_user(ADMIN)).json()["settings"]["max_video_minutes"] == 90
    # back to the defaults for the other tests
    client.put(url, json={"llm_model": TYPHOON, "max_video_minutes": 70}, headers=as_user(ADMIN))

    def down():
        raise OSError("connection refused")
    monkeypatch.setattr(admin, "ollama_models", down)
    assert client.get("/api/v1/admin/ai", headers=as_user(ADMIN)).json()["ollama_ok"] is False
    assert client.put(url, json={"llm_model": TYPHOON, "max_video_minutes": 70}, headers=as_user(ADMIN)).status_code == 503
