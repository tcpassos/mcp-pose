# mcp-pose

A pose editor for a chat, as an [MCP App](https://github.com/modelcontextprotocol/ext-apps): the user poses a 3D
mannequin in the conversation, and your MCP server gets the pose and the pictures that guide an image model to it.

**[Try it in the browser](https://tcpassos.github.io/mcp-pose/)**: the page with a stand-in chat around it, nothing to install.

![The editor in a chat: a mannequin running inside the frame of the picture, with handles on its joints, the guide in a corner and a row of ready poses below](docs/editor.jpg)

- **It knows poses, and nothing else.** No image model is named in it. It makes three guides: the outline (`line`),
  the coloured body (`mesh`) and the OpenPose skeleton (`openpose`). What to do with them is up to your server.
- **From nothing or from a picture.** It opens with a person standing, with a pose saved before, or with the people
  that your server found in a picture, given as 3D points, seen from the same camera.
- **One HTML file.** No server of its own, no network, nothing to install in the chat program.

The user drags the mannequin's parts, picks among 53 ready poses for one or two people and 12 gestures for the hands,
sets the body (age, height, weight, muscle, the proportions of a drawing) and the camera, and presses "Use this pose".

The guides of the pose above, as your server gets them (`line`, `mesh` and `openpose`):

![The same running pose as an outline, as a shaded body and as a coloured skeleton with fingers](docs/guides.jpg)

Two people, in the dark theme:

![Two mannequins of different colours hugging, in the dark theme](docs/two-people.jpg)

On a phone:

<img src="docs/phone.jpg" alt="The editor in a narrow window, with a crouching mannequin" width="300">

## How it fits

```
your server                       chat program                      the page
edit_pose  ── config ──────────►  shows the page  ───────────────►  the user poses the mannequin
save_pose  ◄── pose, guides ────  passes the call on  ◄───────────  "Use this pose"
                                  the user's turn  ◄──────────────  "The pose is ready. You can go on."
```

Once the pose is saved, the page writes in the chat for the user (`ui/message`), so that the assistant goes on by
itself. In a chat program that takes no message from a page, it asks the user to write that they are done.

## With a Python server

```
pip install "git+https://github.com/tcpassos/mcp-pose#subdirectory=python"
```

```python
import mcp_pose

URI, SHAPES = "ui://my-server/pose", "ui://my-server/pose-shapes"

@mcp.resource(URI, mime_type=mcp_pose.RESOURCE_MIME)
def editor() -> str:
    return mcp_pose.page()

@mcp.resource(SHAPES, mime_type="text/plain")
def shapes() -> str:
    return mcp_pose.shapes()

@mcp.tool(meta={"ui": {"resourceUri": URI}}, structured_output=False)
def edit_pose() -> CallToolResult:
    """Show a mannequin for the user to pose."""
    pose_id = new_id()
    config = mcp_pose.pose_config(
        save_tool="save_pose", save_arguments={"pose_id": pose_id}, shapes_resource=SHAPES)
    text, meta = mcp_pose.tool_result(config, pose_id=pose_id, message="Wait for the user to say the pose is ready.")
    return CallToolResult(content=[TextContent(type="text", text=text)], meta=meta)

@mcp.tool(meta={"ui": {"visibility": ["app"]}}, structured_output=False)
def save_pose(pose_id: str, pose: dict, guides: dict) -> str:
    try:
        checked = mcp_pose.read_pose(pose)                          # to store as JSON
        pictures = mcp_pose.read_guides(guides, checked["size"])    # {"line": b"\x89PNG...", ...}
    except mcp_pose.PoseError as exc:
        return json.dumps({"error": str(exc)})
    ...
    return "{}"
```

[`examples/server.py`](examples/server.py) is a whole server, to try and to copy from. There is no library for other
languages yet: the page is [`python/mcp_pose/pose.html`](python/mcp_pose/pose.html), and what it reads is below.

## The config

The page reads it from the result of the tool that opened it, under the key `mcp-pose` of `_meta`, of
`structuredContent` or of a JSON text block. All of it is in [`schema/config.schema.json`](schema/config.schema.json).

| | |
|---|---|
| `version` | `1` |
| `saveTool` | `{ "name", "arguments" }`: called with its arguments plus `pose` and `guides`. It answers with `{}`, `{"message": "…"}` or `{"error": "…"}`, with a text to show to the user |
| `saveUrl` | Where to send them first, see below |
| `sizes` | The sizes of picture to pick from, in pixels. One: nothing to pick. Default: portrait, square and landscape of about one megapixel |
| `guides` | Among `line`, `mesh` and `openpose`. Default: all |
| `poseResource` | URI of a resource of yours whose text is the pose saved last, or empty. Comes before `pose` and `points` |
| `pose` | A pose this page saved |
| `points` | The people found in a picture, see below |
| `image`, `imageTool` | The picture the pose came from, of the size in `sizes`, shown faintly behind the mannequin: `{ "mimeType", "data" }`, or a tool that answers with an image |
| `shapesResource` | URI of the resource with the body shapes (0.9 MB), read once the page is open. Without it, or in a chat program that lets no page read a resource, age, height, weight and muscle are not offered |
| `message` | What the page says in the chat for the user. Empty: nothing |
| `locale` | The language, where the chat program's own is not wanted |
| `bodyNote` | A line of yours under the measures of the body |

**What comes back.** `pose` is a JSON object of 1 to 7 KB: the size of the picture, the camera, and each person's place, bones
and body. Store it as it is: it opens again just the same. `guides` has one picture for each name, `{ "mimeType": "image/png",
"data": "<base64>" }`, of exactly that size; the three take about 0.5 MB in all.

**Opening the same pose again.** A chat program shows the page anew when the user comes back to the conversation, with the
same tool result as the first time. With a `poseResource` the page then opens with what was saved last.
What is not saved yet is kept in the browser, where the chat program gives the page a storage, under the save tool's `arguments`: put
the pose's id there. It gives way to a pose saved from elsewhere in the meantime, and with no `arguments` nothing is kept.

**From a picture.** `points` is `{ "people": [...], "focal": ... }`, for a picture of the first of `sizes`. Each person has named
points in metres, seen from the picture's camera: x to the right, y up, z toward the viewer, so below zero in front of the camera.
`focal` is the camera's focal length in pixels (default: the picture's diagonal). The shoulders and the hips are needed; the more
of the others there are, the closer the pose:

```
nose  ear_l ear_r  shoulder_l shoulder_r  elbow_l elbow_r  wrist_l wrist_r
hip_l hip_r  knee_l knee_r  ankle_l ankle_r  toes_l toes_r
hand_l hand_r        21 points each: the wrist, then each finger from its base to its tip, thumb first
```

Left and right are the person's own. The mannequin keeps its own lengths, so its joints fall near those of the picture, not
exactly on them. Send only the people to edit, two at most: a detector also finds the ones in the background.

**Past the chat program, with `saveUrl`.** Half a megabyte of base64 in a tool call is a lot for a chat program that shows calls to the
user. With a `saveUrl` the page first sends `{ "pose", "guides" }` there, as the JSON body of a `POST`. An answer of 2xx is a save, and its
JSON is read as the save tool's. When the request cannot be made at all, the page calls the save tool, as if there were no
`saveUrl`. A chat program frames the page away from every host that the server did not name: put the origin in
`_meta.ui.csp.connectDomains` of the page's resource. The request comes from a page with no origin and carries no cookies, so answer
it, and the `OPTIONS` request before it, with `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Headers: Content-Type`, and put
in the URL what tells which pose this is and that it may be stored: an id that cannot be guessed.

## Chat programs

| | |
|---|---|
| Open WebUI 0.14.0 | Tried with [`examples/server.py`](examples/server.py) and a stand-in for the language model, wide and as narrow as a phone. Asks the user to confirm the save, and then the message. Offers no whole window. The saved pose is there again when the conversation is opened again |
| Others | Not tried yet. The page speaks MCP Apps `2026-01-26` and uses `ui/initialize`, `tools/call`, `resources/read`, `ui/message`, `ui/request-display-mode` and size notifications. Where one is not offered, it does without, as told above |

The page is in English and Brazilian Portuguese, by the chat program's language. [Adding one](src/locales/README.md) takes a table.

## Develop

```
npm install
npm run build       # dist/index.html, copied with the body shapes to python/mcp_pose
npm test            # the config, the texts and the saving, without a browser
npm run e2e         # the built page in Chromium, framed by a stand-in chat program
npm run playground  # dist/playground.html: the page with a stand-in chat, to try by hand
pip install -e "python[test,example]" && pytest python
```

The built page is committed in the Python package, so that installing from git needs no Node. CI fails when it is not the one
that the sources build.

```
src/core/       the config, a saved pose, the points of a picture, the texts (no DOM)
src/host/       the chat program: MCP Apps over postMessage, and the save
src/mannequin/  the 3D person: loading, bodies, posing, the camera, the guides, a pose from points (no page)
src/editor/     the editor: handles, cards, gallery, camera
src/data/       the mannequin, its body shapes and the ready poses
python/         the page and the server's side, for Python
```

## License

MIT. The mannequin comes from [MakeHuman](http://www.makehumancommunity.org) (CC0), by way of
[ComfyUI-Poser3D](licenses/ComfyUI-Poser3D-Apache-2.0.txt) (Apache 2.0), and the page includes three.js (MIT). See [`NOTICE`](NOTICE).
