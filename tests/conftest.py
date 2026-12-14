import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
seen = {}


def pytest_runtest_logreport(report):
    if "test_shams_guard.py::" not in report.nodeid:
        return
    name = report.nodeid.split("::")[-1].split("[")[0]
    if report.failed:
        seen[name] = "FAIL"
    elif report.skipped:
        seen.setdefault(name, "PENDING")
    elif report.when == "call":
        seen.setdefault(name, "PASS")


def pytest_sessionfinish(session, exitstatus):
    if (
        not seen
        or session.config.option.keyword
        or session.config.option.markexpr
        or session.testscollected < 30
    ):
        return
    path = ROOT / "backend/test_results.json"
    stamp = datetime.now(timezone.utc).isoformat()
    path.with_suffix(".tmp").write_text(
        json.dumps(
            {k: dict(status=v, lastRun=stamp) for k, v in seen.items()}, indent=2
        )
    )
    path.with_suffix(".tmp").replace(path)
