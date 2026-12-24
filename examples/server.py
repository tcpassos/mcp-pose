"""A small MCP server that uses mcp-pose, to try the page in a chat program and to copy from.
It keeps poses in a folder, each with the pictures that guide an image model.

    pip install "mcp>=2" ./python
    python examples/server.py ./poses                # stdio
    python examples/server.py ./poses --http [PORT]  # streamable HTTP, on this computer

Tools for the assistant: `edit_pose(pose_id)` and `get_pose(pose_id)`. The page's own tool,
`save_pose`, is marked `visibility: ["app"]`, which a chat program that follows MCP Apps keeps
away from the language model.
"""
from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import Image, MCPServer
from mcp.types import CallToolResult, TextContent

import mcp_pose

FOLDER = Path(sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else ".").resolve()
URI = "ui://mcp-pose/editor"
SHAPES = "ui://mcp-pose/shapes"
OPENS_PAGE = {"ui": {"resourceUri": URI}, "ui/resourceUri": URI}
PAGE_ONLY = {"ui": {"visibility": ["app"]}}

mcp = MCPServer("mcp-pose-example")


@mcp.resource(URI, name="editor", title="Pose editor", mime_type=mcp_pose.RESOURCE_MIME)
def editor() -> str:
    return mcp_pose.page()


@mcp.resource(SHAPES, name="shapes", title="Body shapes", mime_type="text/plain")
def shapes() -> str:
    return mcp_pose.shapes()


@mcp.resource("pose://{pose_id}", name="pose", title="Saved pose", mime_type="application/json")
def saved_pose(pose_id: str) -> str:
    """The pose saved last, or nothing: the page reads it when it is shown again."""
    path = _file(pose_id, "pose.json")
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def _file(pose_id: str, name: str) -> Path:
    if not (pose_id.isascii() and pose_id.isalnum() and len(pose_id) <= 64):
        raise ValueError("not a pose id")
    return FOLDER / f"{pose_id}.{name}"


@mcp.tool(meta=OPENS_PAGE, structured_output=False)
def edit_pose(pose_id: str = "") -> CallToolResult:
    """Show a mannequin for the user to pose. With the id of a saved pose, opens that one again.
    The user says when the pose is ready; then call get_pose with the id."""
    pose_id = pose_id or uuid.uuid4().hex[:8]
    try:
        if pose_id.lower() != pose_id:
            raise ValueError("not a pose id")
        _file(pose_id, "pose.json")
    except ValueError as exc:
        return CallToolResult(is_error=True, content=[TextContent(type="text", text=str(exc))])
    config = mcp_pose.pose_config(
        save_tool="save_pose", save_arguments={"pose_id": pose_id},
        pose_resource=f"pose://{pose_id}", shapes_resource=SHAPES)
    text, meta = mcp_pose.tool_result(
        config, pose_id=pose_id, message="The mannequin is on screen. Wait for the user to say the pose is ready.")
    return CallToolResult(content=[TextContent(type="text", text=text)], meta=meta)


@mcp.tool(meta=PAGE_ONLY, structured_output=False)
def save_pose(pose_id: str, pose: dict[str, Any], guides: dict[str, Any]) -> str:
    """For the editor page, not for the assistant: store the pose and its guides."""
    try:
        checked = mcp_pose.read_pose(pose)
        pictures = mcp_pose.read_guides(guides, checked["size"])
        FOLDER.mkdir(parents=True, exist_ok=True)
        for name, png in pictures.items():
            _file(pose_id, f"{name}.png").write_bytes(png)
        _file(pose_id, "pose.json").write_text(json.dumps(checked), encoding="utf-8")
    except (ValueError, OSError) as exc:
        return json.dumps({"error": str(exc)})
    return "{}"


@mcp.tool(structured_output=False)
def get_pose(pose_id: str) -> list[Any]:
    """The pictures of a saved pose: its outline, its coloured body and its OpenPose skeleton."""
    found = [(name, _file(pose_id, f"{name}.png")) for name in mcp_pose.GUIDES]
    pictures = [Image(data=path.read_bytes(), format="png") for _, path in found if path.is_file()]
    return pictures or ["This pose was not saved yet."]


if __name__ == "__main__":
    if "--http" in sys.argv:
        port = sys.argv[sys.argv.index("--http") + 1 :]
        mcp.run("streamable-http", port=int(port[0]) if port else 8000)
    else:
        mcp.run("stdio")
