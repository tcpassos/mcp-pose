"""What the server tells the page: see `schema/config.schema.json`."""
from __future__ import annotations

import base64
import json
from collections.abc import Iterable
from typing import Any
from urllib.parse import urlsplit

from mcp_pose.saved import GUIDES, PEOPLE_MAX, SIDE_MAX, SIDE_MIN, is_numbers, is_size, read_pose

#: The key the config travels under, in `_meta` and in the tool's JSON text.
CONFIG_KEY = "mcp-pose"
_NEEDED = ("shoulder_l", "shoulder_r", "hip_l", "hip_r")
_JOINTS = _NEEDED + ("nose",) + tuple(
    f"{name}_{side}" for name in ("ear", "elbow", "wrist", "knee", "ankle", "toes") for side in "lr")
_HAND_POINTS = 21


def pose_config(
    *,
    save_tool: str,
    save_arguments: dict[str, Any] | None = None,
    save_url: str | None = None,
    sizes: Iterable[tuple[int, int]] | None = None,
    guides: Iterable[str] | None = None,
    pose: dict[str, Any] | None = None,
    points: dict[str, Any] | None = None,
    pose_resource: str | None = None,
    shapes_resource: str | None = None,
    image: bytes | None = None,
    image_mime: str = "image/jpeg",
    image_tool: str | None = None,
    image_arguments: dict[str, Any] | None = None,
    message: str | None = None,
    locale: str | None = None,
    body_note: str | None = None,
) -> dict[str, Any]:
    """A config for the page.

    When the user is done, the page calls `save_tool` with `save_arguments` plus `pose` and
    `guides`. With a `save_url` (https or http) it first sends those two there, as the JSON body
    of a POST, and calls the save tool only when that request cannot be made at all.

    `sizes` are the sizes of picture the user can pick, in pixels: one, and there is nothing to
    pick. `guides` are the pictures of the pose to make, among `GUIDES` (default: all).

    What the editor opens with: `pose`, one it saved before; or `points`, the people found in a
    picture, as `{"people": [{"nose": [x, y, z], ...}], "focal": ...}`, for a picture of the
    first of `sizes`; or, with neither, a person standing. `pose_resource` is the URI of a
    resource of yours whose text is the pose saved last, or empty: it comes before the other
    two, so that the pose is there again when the chat program shows the page anew.

    `shapes_resource` is the URI of the resource that serves `shapes()`. Without it the user
    changes the pose and the drawing's proportions, but not age, height, weight and muscle.

    `image` (the bytes) or `image_tool` (a tool of yours that answers with an image) is the
    picture the pose came from, shown faintly behind the mannequin.

    `message` is what the page says in the chat, as the user, once the pose is saved, so that
    the assistant goes on; an empty one says nothing. By default it is a short line in the
    user's language. `locale` sets that language, where the chat program's own is not wanted.
    `body_note` is a line of yours under the measures of the body.
    """
    config: dict[str, Any] = {"version": 1, "saveTool": _tool(save_tool, save_arguments)}
    if save_url is not None:
        address = urlsplit(save_url)
        if address.scheme not in ("https", "http") or not address.netloc:
            raise ValueError("save_url must be an https or http URL")
        config["saveUrl"] = save_url
    if sizes is not None:
        config["sizes"] = [list(size) for size in sizes]
        if not config["sizes"] or not all(is_size(size) for size in config["sizes"]):
            raise ValueError(f"sizes must be pairs of whole numbers from {SIDE_MIN} to {SIDE_MAX}")
    if guides is not None:
        config["guides"] = list(dict.fromkeys(guides))
        if not config["guides"] or any(name not in GUIDES for name in config["guides"]):
            raise ValueError(f"guides must be some of {', '.join(GUIDES)}")
    if pose is not None:
        config["pose"] = read_pose(pose)
    if points is not None:
        config["points"] = _points(points)
    if image is not None:
        if image_mime not in ("image/png", "image/jpeg", "image/webp"):
            raise ValueError("image must be a PNG, a JPEG or a WebP")
        config["image"] = {"mimeType": image_mime, "data": base64.b64encode(image).decode("ascii")}
    if image_tool is not None:
        config["imageTool"] = _tool(image_tool, image_arguments)
    texts = {"poseResource": pose_resource, "shapesResource": shapes_resource, "message": message,
             "locale": locale, "bodyNote": body_note}
    config.update({key: text for key, text in texts.items() if text is not None})
    return config


def tool_result(config: dict[str, Any], **told: Any) -> tuple[str, dict[str, Any]]:
    """The two halves of the answer of the tool that opens the page: the JSON text of its
    result and its `_meta`.

    The whole config goes in `_meta`, which a chat program does not show the language model. The
    text carries it too, for a chat program that does not pass `_meta` on, without what the page
    can ask for by itself: the picture, and the pose where there is a `poseResource`. `told` is
    added to the text for the language model to read (a `message`, an id).
    """
    left_out = {"image", "pose"} if "poseResource" in config else {"image"}
    light = {key: value for key, value in config.items() if key not in left_out}
    return json.dumps({**told, CONFIG_KEY: light}), {CONFIG_KEY: config}


def _tool(name: str, arguments: dict[str, Any] | None) -> dict[str, Any]:
    if not name:
        raise ValueError("a tool needs a name")
    return {"name": name, "arguments": dict(arguments or {})}


def _points(value: dict[str, Any]) -> dict[str, Any]:
    """The page's own rules, so a mistake shows here and not when the page opens."""
    people, focal = value.get("people"), value.get("focal")
    if not isinstance(people, (list, tuple)) or not 1 <= len(people) <= PEOPLE_MAX:
        raise ValueError(f"points needs 1 to {PEOPLE_MAX} people")
    points: dict[str, Any] = {"people": [_person(person) for person in people]}
    if focal is not None:
        if not is_numbers([focal], 1) or focal <= 0:
            raise ValueError("the focal of points must be a number of pixels")
        points["focal"] = focal
    return points


def _person(value: dict[str, Any]) -> dict[str, Any]:
    person: dict[str, Any] = {}
    for name in _JOINTS:
        point = value.get(name)
        if point is None:
            continue
        if not is_numbers(point, 3) or (short := _short(point))[2] >= 0:
            raise ValueError(f"{name} must be [x, y, z] in front of the camera (z below zero)")
        person[name] = short
    missing = [name for name in _NEEDED if name not in person]
    if missing:
        raise ValueError(f"a person of points needs {', '.join(missing)}")
    for name in ("hand_l", "hand_r"):
        hand = value.get(name)
        if hand is None:
            continue
        if not isinstance(hand, (list, tuple)) or len(hand) != _HAND_POINTS or not all(is_numbers(p, 3) for p in hand):
            raise ValueError(f"{name} must be {_HAND_POINTS} points")
        person[name] = [_short(point) for point in hand]
    return person


def _short(point: Any) -> list[float]:
    """To a tenth of a millimetre: enough, and much shorter as text."""
    return [round(float(n), 4) for n in point]
