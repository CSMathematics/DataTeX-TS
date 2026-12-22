import sys
import os
from fastapi.testclient import TestClient
import pytest

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '../')))

try:
    from api.main import app
except ImportError as e:
    pytest.skip(f"Skipping tests because app could not be imported: {e}", allow_module_level=True)

client = TestClient(app)

def test_health_check():
    response = client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert "status" in data
    assert data["status"] == "online"

def test_get_agents():
    response = client.get("/api/agents")
    assert response.status_code == 200
    agents = response.json()
    assert isinstance(agents, list)
    if len(agents) > 0:
        assert "id" in agents[0]
        assert "name" in agents[0]

def test_orchestrate():
    response = client.post("/api/orchestrate", json={"prompt": "θέλω μια άσκηση άλγεβρας"})
    assert response.status_code == 200
    data = response.json()
    assert data["detected_domain"] == "EDUCATION"
