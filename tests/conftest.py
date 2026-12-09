import asyncio
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
REPORTS_PYTEST_DIR = Path(__file__).resolve().parent.parent / "reports" / "pytest"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import reset_and_seed  # noqa: E402

_PYTEST_RESULTS: list[dict] = []
_PYTEST_START = 0.0


def pytest_sessionstart(session):
    global _PYTEST_START
    _PYTEST_RESULTS.clear()
    _PYTEST_START = time.perf_counter()


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    rep = outcome.get_result()
    if rep.when == "call":
        _PYTEST_RESULTS.append({
            "nodeid": item.nodeid,
            "outcome": rep.outcome.upper(),
            "duration_ms": round(rep.duration * 1000.0, 2),
        })


def pytest_sessionfinish(session, exitstatus):
    REPORTS_PYTEST_DIR.mkdir(parents=True, exist_ok=True)
    passed = sum(1 for r in _PYTEST_RESULTS if r["outcome"] == "PASSED")
    failed = sum(1 for r in _PYTEST_RESULTS if r["outcome"] != "PASSED")
    report = {
        "suite": "Backend_Pytest_Suite",
        "status": "PASS" if exitstatus == 0 and failed == 0 else "FAIL",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "duration_ms": round((time.perf_counter() - _PYTEST_START) * 1000.0, 2),
        "total": len(_PYTEST_RESULTS),
        "passed": passed,
        "failed": failed,
        "cases": _PYTEST_RESULTS,
    }
    (REPORTS_PYTEST_DIR / "pytest_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


class SyncASGIClient:
    """Lightweight synchronous wrapper around httpx.AsyncClient + ASGITransport."""

    def __init__(self, asgi_app):
        self._app = asgi_app

    def request(self, method: str, url: str, **kwargs):
        async def _do():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self._app),
                base_url="http://testserver",
            ) as client:
                return await client.request(method, url, **kwargs)

        return asyncio.run(_do())

    def get(self, url: str, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs):
        return self.request("POST", url, **kwargs)

    def put(self, url: str, **kwargs):
        return self.request("PUT", url, **kwargs)


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        reset_and_seed(db)
    finally:
        db.close()
    yield


@pytest.fixture
def client():
    return SyncASGIClient(app)
