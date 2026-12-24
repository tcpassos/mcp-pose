"""The page itself, one self-contained HTML file, and the body shapes it asks for once it is open."""
from __future__ import annotations

from importlib import resources

#: The MIME type an MCP App resource is served with.
RESOURCE_MIME = "text/html;profile=mcp-app"


def page() -> str:
    """The pose editor, to serve as a `ui://` resource."""
    return _read("pose.html")


def shapes() -> str:
    """The body shapes (age, height, weight, muscle), to serve as a text resource and name in
    `shapes_resource`. They are apart from the page so that it opens sooner."""
    return _read("shapes.txt")


def _read(name: str) -> str:
    return resources.files("mcp_pose").joinpath(name).read_text(encoding="utf-8")
