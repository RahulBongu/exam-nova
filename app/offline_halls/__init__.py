from flask import Blueprint

bp = Blueprint("halls", __name__, url_prefix="/halls")

from app.offline_halls import routes  # noqa: E402, F401
