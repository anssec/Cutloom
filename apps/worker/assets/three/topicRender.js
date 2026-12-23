import * as THREE from 'three';
import { createScene } from './scene.js';

const root = document.querySelector('[data-composition-id]');
const canvas = document.getElementById('gl-canvas');
const width = Number(root.dataset.width);
const height = Number(root.dataset.height);
const topicData = window.__TOPIC_3D_DATA__ || { chapters: [] };

function withSeededRandom(seed, build) {
  const nativeRandom = Math.random;
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return build();
  } finally {
    Math.random = nativeRandom;
  }
}

function probeGpu() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return { renderer: '', software: true };
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = String(
      debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '',
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      renderer: rendererName,
      software: /swiftshader|llvmpipe|lavapipe|softpipe|mesa offscreen|software/i.test(rendererName),
    };
  } catch {
    return { renderer: '', software: true };
  }
}

const gpu = probeGpu();
const options = window.__TOPIC_3D_OPTIONS__ || {};
const requestedScale = Number(options.renderScale);
const renderScale =
  Number.isFinite(requestedScale) && requestedScale > 0
    ? Math.min(1, requestedScale)
    : gpu.software
      ? 0.65
      : 1;
const shadows = typeof options.shadows === 'boolean' ? options.shadows : !gpu.software;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !gpu.software,
  alpha: false,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(1);
renderer.setSize(Math.max(1, Math.round(width * renderScale)), Math.max(1, Math.round(height * renderScale)), false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

let scene = null;
let camera = null;
let poseAt = null;
let shownTime = null;
const pixel = new Uint8Array(4);

function waitForGpu() {
  const gl = renderer.getContext();
  renderer.setRenderTarget(null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
}

async function setup() {
  await document.fonts.ready;
  const built = withSeededRandom(1, () => createScene({ data: topicData, aspect: width / height }));
  scene = built.scene;
  camera = built.camera;
  poseAt = built.poseAt;
  poseAt(0);
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  waitForGpu();
}

async function draw(time) {
  if (time === shownTime || !scene || !camera || !poseAt) return;
  shownTime = null;
  poseAt(time);
  renderer.render(scene, camera);
  shownTime = time;
}

const ready = setup();
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady['topic-3d'] = ready;

let queue = ready;
window.addEventListener('hf-seek', (event) => {
  const { time } = event.detail;
  queue = queue
    .catch(() => {})
    .then(() => ready)
    .then(() => draw(time));
  event.detail.waitUntil(queue);
});
