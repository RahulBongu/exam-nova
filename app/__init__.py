from __future__ import annotations

import atexit
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from sqlalchemy import event
from sqlalchemy.engine import Engine

from app.config import resolve_config
from app.extensions import csrf, db, login_manager, migrate, socketio
from app.services.hall_worker import hall_worker_manager
from app.services.security import enforce_password_change_redirect


@event.listens_for(Engine, "connect")
def _enable_sqlite_fks(dbapi_connection, connection_record):
    # Ensure foreign keys & WAL/busy timeout on SQLite connections
    try:
        module_name = dbapi_connection.__class__.__module__
        if "sqlite" in module_name:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    except Exception:
        pass


def create_app(config_override: dict | str | None = None) -> Flask:
    load_dotenv()

    if isinstance(config_override, str):
        cfg_cls = resolve_config(config_override)
    else:
        cfg_cls = resolve_config()

    app = Flask(
        __name__,
        instance_relative_config=True,
        static_folder="static",
        template_folder="templates",
    )
    app.config.from_object(cfg_cls)
    if isinstance(config_override, dict):
        app.config.update(config_override)

    # Ensure private runtime directories exist outside app/static
    for key in ("INSTANCE_PATH", "EVIDENCE_DIR", "UPLOAD_TMP_DIR", "CERTS_DIR", "VIDEO_FIXTURES_DIR"):
        Path(app.config[key]).mkdir(parents=True, exist_ok=True)

    # Initialize extensions
    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)
    csrf.init_app(app)
    socketio.init_app(app, async_mode="threading", cors_allowed_origins=app.config.get("SOCKETIO_CORS_ALLOWED_ORIGINS"))
    from app.online_monitoring.sockets import register_socket_handlers
    register_socket_handlers(socketio)

    # Import models so Alembic / SQLAlchemy metadata sees all tables
    from app import models  # noqa: F401
    from app.models.users import User

    @login_manager.user_loader
    def load_user(user_id: str):
        try:
            return db.session.get(User, int(user_id))
        except (TypeError, ValueError):
            return None

    # Register blueprints
    from app.academics import bp as academics_bp
    from app.admin import bp as admin_bp
    from app.auth import bp as auth_bp
    from app.exams import bp as exams_bp
    from app.incidents import bp as incidents_bp
    from app.main import bp as main_bp
    from app.notifications import bp as notifications_bp
    from app.offline_halls import bp as halls_bp
    from app.online_monitoring import bp as monitoring_bp
    from app.reports import bp as reports_bp
    from app.support import bp as support_bp

    app.register_blueprint(main_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(academics_bp)
    app.register_blueprint(exams_bp)
    app.register_blueprint(monitoring_bp)
    app.register_blueprint(halls_bp)
    app.register_blueprint(incidents_bp)
    app.register_blueprint(reports_bp)
    app.register_blueprint(notifications_bp)
    app.register_blueprint(support_bp)

    # Enforce forced password change on first login
    app.before_request(enforce_password_change_redirect)

    # Security response headers
    @app.after_request
    def _security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        response.headers.setdefault(
            "Permissions-Policy",
            "camera=(self), microphone=(self), fullscreen=(self), geolocation=()",
        )
        # Allow local static assets, inline styles needed for Jinja polish, data URIs for QR/snapshots, blob/wasm for MediaPipe
        csp = (
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "media-src 'self' blob:; "
            "connect-src 'self' ws: wss:; "
            "font-src 'self' data:; "
            "worker-src 'self' blob:; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )
        response.headers.setdefault("Content-Security-Policy", csp)
        return response

    # Error handlers
    @app.errorhandler(403)
    def err_403(e):
        if request.path.startswith("/api/") or "/api/" in request.path:
            return jsonify({"error": "Forbidden"}), 403
        return render_template("errors/error.html", code=403, title="Access denied", message="You do not have permission to view this page or perform this action."), 403

    @app.errorhandler(404)
    def err_404(e):
        if request.path.startswith("/api/") or "/api/" in request.path:
            return jsonify({"error": "Not found"}), 404
        return render_template("errors/error.html", code=404, title="Page not found", message="The requested record does not exist or is outside your authorized scope."), 404

    @app.errorhandler(500)
    def err_500(e):
        db.session.rollback()
        if request.path.startswith("/api/") or "/api/" in request.path:
            return jsonify({"error": "Internal server error"}), 500
        return render_template("errors/error.html", code=500, title="Unexpected error", message="Something went wrong while processing your request. The error has been noted without exposing sensitive details."), 500

    # Template context helpers
    @app.context_processor
    def _inject_globals():
        return {
            "app_name": "Smart ExamGuard",
            "env_name": app.config["ENV_NAME"],
        }

    # Graceful shutdown of background camera workers
    atexit.register(hall_worker_manager.shutdown_all)

    # CLI commands
    @app.cli.command("run-retention")
    def cli_retention():
        from app.services.evidence_storage import run_evidence_retention

        res = run_evidence_retention()
        print("Retention summary:", res)

    return app
