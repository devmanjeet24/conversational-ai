"""The fake-AI server of the browser tests must never start on a real database."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("url", ["postgresql://user:pw@db.example.com/app", ""])
def test_it_refuses_anything_but_sqlite_and_does_not_print_the_address(url):
    r = subprocess.run([sys.executable, "-m", "backend.tests.e2e_server"], cwd=ROOT, env={**os.environ, "DATABASE_URL": url}, capture_output=True, text=True, timeout=60)
    assert r.returncode != 0 and "only runs on a throw-away SQLite database" in r.stderr
    assert "example.com" not in r.stderr
