from flask import Blueprint

bp = Blueprint("academics", __name__, url_prefix="/academics")

from app.academics import routes  # noqa: E402, F401
