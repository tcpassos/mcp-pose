// The page: it meets the chat program, reads what the server asks for, and opens the editor with it.
import './style.css';
import { CONFIG_KEY, readConfig } from './core/config.js';
import { Draft, draftKey } from './core/drafts.js';
import { readPose } from './core/pose.js';
import { pickLanguage, setLanguage, t, translate } from './core/i18n.js';
import { ChatHost, configIn, pictureIn } from './host/host.js';
import { NotSent, store } from './host/save.js';
import { bodyFile, unpack } from './data/files.js';
import { load, NORMAL, useShapes } from './mannequin/figure.js';
import { notice, openEditor, setExpanded, shapesCame, showOriginal } from './editor/editor.js';

const TALL = 660; // pixels in the conversation, and on a narrow screen, where the chat's own box takes a good part
const TALL_NARROW = 560;

const host = new ChatHost({ name: 'mcp-pose', version: __VERSION__ });
let config,
  draft,
  opened = false,
  asked = ''; // the room asked for last

function speak(locale) {
  setLanguage(pickLanguage(config?.locale, locale, ...navigator.languages));
  translate(document);
}
function fail(text) {
  const status = document.getElementById('status');
  status.removeAttribute('data-t');
  status.className = 'whole error';
  status.textContent = text;
}

/** The page follows the chat program's theme, its display mode and the room it gives. */
function follow(context) {
  if (context.theme) document.documentElement.dataset.theme = context.theme;
  const full = context.displayMode === 'fullscreen';
  setExpanded(!!context.availableDisplayModes?.includes('fullscreen') || full, full);
  askRoom();
}
function askRoom() {
  const { displayMode, maxHeight = Infinity } = host.context;
  if (displayMode === 'fullscreen') return;
  const room = [innerWidth, Math.round(Math.min(innerWidth < 600 ? TALL_NARROW : TALL, maxHeight))];
  if (asked === (asked = String(room))) return;
  host.notifySize(...room);
}

/** The pose stored last, where the server has one. Throws when there is one that does not open. */
async function storedPose() {
  const text = config.poseResource && (await host.readResource(config.poseResource));
  if (!text) return undefined;
  const pose = readPose(JSON.parse(text));
  if (!pose) throw new Error('not a pose');
  return pose;
}

async function bodyShapes() {
  if (!config.shapesResource) return false;
  try {
    const text = await host.readResource(config.shapesResource);
    if (!text) return false;
    useShapes(await (await unpack(text.trim())).json());
    return true;
  } catch (error) {
    console.warn('mcp-pose: the body shapes could not be read', error);
    return false;
  }
}

async function originalPicture() {
  try {
    return config.image ?? (config.imageTool && pictureIn(await host.callTool(config.imageTool)));
  } catch (error) {
    console.warn('mcp-pose: the original picture could not be read', error);
    return undefined;
  }
}

/** Saves. Answers with what the server says, or throws what to show the person. */
async function use(saved) {
  try {
    const said = await store(host, config, saved);
    draft.saved(saved.pose);
    return said;
  } catch (error) {
    const text = error instanceof NotSent ? t('save.not_sent') : t('save.failed', { reason: error.message }).trim();
    throw new Error(text, { cause: error });
  }
}

/** Tells the chat for the person that the pose is saved. False when they have to do it themselves. */
async function tellChat() {
  const text = config.message ?? t('save.message');
  return !!text && (await host.say(text));
}

async function expand() {
  const mode = host.context.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
  try {
    await host.setDisplayMode(mode);
  } catch (error) {
    console.warn('mcp-pose: the display mode did not change', error);
  }
  follow(host.context);
}

const hasBody = pose =>
  pose?.figures.some(f => f.body && Object.keys(NORMAL).some(k => (f.body[k] ?? NORMAL[k]) !== NORMAL[k]));

async function open(result, mannequin) {
  try {
    config = readConfig(configIn(result, CONFIG_KEY));
  } catch (error) {
    if (result.isError) return fail(t('page.tool_failed', { reason: error.message }));
    console.error(error);
    return fail(t('page.no_config'));
  }
  speak(host.context.locale);
  follow(host.context); // the names that depend on the display mode, in the config's language
  const shapes = bodyShapes();
  let unread = false;
  const stored = await storedPose().catch(error => {
    console.warn('mcp-pose: the stored pose could not be read', error);
    unread = true;
  });
  const given = stored ?? config.pose;
  draft = new Draft(draftKey(config), given ?? config.points);
  const pose = draft.read() ?? given;
  try {
    await mannequin;
  } catch (error) {
    console.error(error);
    return fail(t('page.mannequin_failed'));
  }
  if (hasBody(pose)) await shapes;
  document.getElementById('status').removeAttribute('data-t');
  const { sizes, guides, bodyNote, points } = config;
  opened = openEditor({
    sizes,
    guides,
    bodyNote,
    pose,
    points,
    onChange: made => draft.write(made),
    onUse: use,
    onSaved: tellChat,
    onExpand: expand,
  });
  if (!opened) return;
  document.body.dataset.ready = 'true';
  if (unread) notice(t('page.stored_failed'));
  shapes.then(came => came && shapesCame());
  originalPicture().then(picture => picture && showOriginal(picture));
}

async function start() {
  speak();
  const mannequin = bodyFile().then(load);
  mannequin.catch(() => {}); // told once the page is asked to open
  const result = new Promise(done => host.onToolResult(done));
  host.onToolCancelled(() => !opened && fail(t('page.cancelled')));
  host.onContext(context => {
    if (!opened) speak(context.locale);
    follow(context);
  });
  const context = await host.connect();
  speak(context.locale);
  follow(context);
  addEventListener('resize', askRoom);
  await open(await result, mannequin);
}

start().catch(error => {
  console.error(error);
  fail(t('page.failed'));
});
