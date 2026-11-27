"""Point VODA at a throwaway data directory before anything imports `server`."""
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ['VODA_DATA_DIR'] = tempfile.mkdtemp(prefix='voda-test-')

import server  # noqa: E402

assert str(server.DATA).startswith(tempfile.gettempdir()), 'tests must never use the real data/ directory'
server.init_db()
