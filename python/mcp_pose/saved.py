"""What the page saves: a pose, and the pictures of it that guide an image model."""
from __future__ import annotations

import base64
import binascii
import json
import math
from typing import Any

GUIDES = ("line", "mesh", "openpose")
SIDE_MIN, SIDE_MAX = 64, 4096
PEOPLE_MAX = 2
PARTS_MAX = 100  # bones of a person, or measures of a body: more than the mannequin has
#: The most bytes a guide may have. Real ones are far below it.
GUIDE_BYTES_MAX = 16 * 1024 * 1024
_PNG = b"\x89PNG\r\n\x1a\n"


class PoseError(ValueError):
    """What came is not what the page sends."""


def read_pose(value: Any) -> dict[str, Any]:
    """The pose the page sent, or one stored from it, checked: a dict to store as JSON and to
    give back to `pose_config`. Takes the dict or its JSON text.

    `size` is the width and height of the picture it was made for, in pixels.
    """
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (ValueError, RecursionError) as exc:
            raise PoseError("the pose is not JSON") from exc
    if not isinstance(value, dict) or value.get("version") != 1:
        raise PoseError("not a pose of version 1")
    size, camera, figures = value.get("size"), value.get("camera"), value.get("figures")
    if not is_size(size):
        raise PoseError(f"the size of a pose must be two whole numbers from {SIDE_MIN} to {SIDE_MAX}")
    if not (isinstance(camera, dict) and all(_finite(camera.get(key)) for key in ("az", "el", "dist"))
            and 0.1 <= camera["dist"] <= 50 and is_numbers(camera.get("target"), 3)):
        raise PoseError("the pose has no camera")
    if not isinstance(figures, list) or not 1 <= len(figures) <= PEOPLE_MAX:
        raise PoseError(f"a pose has 1 to {PEOPLE_MAX} people")
    return {
        "version": 1, "size": list(size),
        "camera": {key: camera[key] for key in ("az", "el", "dist", "target")},
        "figures": [_figure(figure) for figure in figures],
    }


def _figure(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or not is_numbers(value.get("at"), 3) or not _finite(value.get("turn")):
        raise PoseError("a person of the pose has no place")
    turns = value.get("q")
    if not isinstance(turns, dict) or len(turns) > PARTS_MAX:
        raise PoseError("the pose has no bones, or too many")
    if not all(is_numbers(q, 4) and math.hypot(*q) > 0.5 for q in turns.values()):
        raise PoseError("the turns of the bones must be quaternions")
    figure = {"at": value["at"], "turn": value["turn"], "q": turns}
    body = value.get("body")
    if body is not None:
        if not isinstance(body, dict) or len(body) > PARTS_MAX or not all(_finite(measure) for measure in body.values()):
            raise PoseError("the measures of a body must be numbers")
        figure["body"] = body
    return figure


def read_guides(value: Any, size: tuple[int, int] | list[int] | None = None) -> dict[str, bytes]:
    """The guide pictures the page sent, each the bytes of a PNG file, by name (`GUIDES`).

    With `size`, the one of the pose, each guide must have that width and height.
    """
    if not isinstance(value, dict) or not value:
        raise PoseError("no guides")
    guides = {}
    for name, picture in value.items():
        if name not in GUIDES:
            raise PoseError("not a guide this page makes")
        data = picture.get("data") if isinstance(picture, dict) else None
        if not isinstance(data, str) or len(data) > GUIDE_BYTES_MAX * 4 // 3 + 4:
            raise PoseError(f"the guide {name} has no picture")
        try:
            png = base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise PoseError(f"the guide {name} is not base64") from exc
        if not png.startswith(_PNG) or png[12:16] != b"IHDR" or len(png) < 33:
            raise PoseError(f"the guide {name} is not a PNG")
        found = int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")
        if size is not None and found != tuple(size):
            raise PoseError(f"the guide {name} is not of the size of the pose")
        guides[name] = png
    return guides


def _finite(value: Any) -> bool:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:  # a whole number past any float
        return False


def is_numbers(value: Any, count: int) -> bool:
    return isinstance(value, (list, tuple)) and len(value) == count and all(_finite(n) for n in value)


def is_size(value: Any) -> bool:
    return is_numbers(value, 2) and all(isinstance(n, int) and SIDE_MIN <= n <= SIDE_MAX for n in value)
