"""Retention cleanup CLI — deletes expired eligible evidence, skips holds/active incidents."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import create_app
from app.services.evidence_storage import run_evidence_retention


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Smart ExamGuard evidence retention job")
    parser.add_argument("--dry-run", action="store_true", help="Preview deletions without removing files")
    args = parser.parse_args()
    app = create_app()
    with app.app_context():
        summary = run_evidence_retention(dry_run=args.dry_run)
        print("Retention result:", summary)
        return 1 if summary["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
