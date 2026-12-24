// The page: it meets the chat program, reads what the server asks for, and opens the editor with it.
import './style.css';
import { CONFIG_KEY, readConfig } from './core/config.js';
import { readPose } from './core/pose.js';
import { pickLanguage, setLanguage, t, translate } from './core/i18n.js';
import { ChatHost, configIn, pictureIn } from './host/host.js';
import { NotSent, store } from './host/save.js';
import { bodyFile, unpack } from './data/files.js';
import { load, NORMAL, useShapes } from './mannequin/figure.js';
import { openEditor, setExpanded, shapesCame, showOriginal } from './editor/editor.js';

const TALL = 660; // pixels in the conversation, and on a narrow screen, where the chat's own box takes a good part
const TALL_NARROW = 560;

const host = new ChatHost({ name: 'mcp-pose', version: __VERSION__ });
let config,
  opened = false;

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
  if (!full) {
    const tall = innerWidth < 600 ? TALL_NARROW : TALL;
    host.notifySize(innerWidth, Math.round(Math.min(tall, context.maxHeight ?? tall)));
  }
}

/** The pose stored last, where the server has one. */
async function storedPose() {
  if (!config.poseResource) return undefined;
  try {
    const text = await host.readResource(config.poseResource);
    return text ? readPose(JSON.parse(text)) : undefined;
  } catch (error) {
    console.warn('mcp-pose: the stored pose could not be read', error);
    return undefined;
  }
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

/** Saves, then tells the chat for the person. Answers with what to show them. */
async function use(pose) {
  let said;
  try {
    said = await store(host, config, pose);
  } catch (error) {
    throw new Error(t(error instanceof NotSent ? 'save.not_sent' : 'save.failed', { reason: error.message }).trim());
  }
  const text = config.message ?? t('save.message');
  if (text && (await host.say(text))) return t('save.sent');
  return said || t('save.saved');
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
    return fail(t('page.no_config', { reason: error.message }));
  }
  speak(host.context.locale);
  const shapes = bodyShapes();
  const pose = (await storedPose()) ?? config.pose;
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
    onUse: use,
    onExpand: expand,
    draft: `mcp-pose-draft ${JSON.stringify(config.saveTool)}`,
  });
  if (!opened) return;
  document.body.dataset.ready = 'true';
  shapes.then(came => came && shapesCame());
  originalPicture().then(picture => picture && showOriginal(picture));
}

async function start() {
  speak();
  const mannequin = bodyFile().then(load);
  mannequin.catch(() => {}); // told once the page is asked to open
  const result = new Promise(done => host.onToolResult(done));
  host.onContext(context => {
    if (!opened) speak(context.locale);
    follow(context);
  });
  const context = await host.connect();
  speak(context.locale);
  follow(context);
  await open(await result, mannequin);
}

start().catch(error => {
  console.error(error);
  fail(t('page.failed'));
});
