const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = new Map([...fs.readFileSync('web/index.html', 'utf8').matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
  value: '2', checked: false, disabled: false, textContent: '', dataset: {},
  style: { setProperty() {} }, classList: { add() {}, remove() {} }, events: {}, attrs: {},
  setAttribute(key, value) { this.attrs[key] = value; },
  addEventListener(name, fn) { (this.events[name] ||= []).push(fn); },
  querySelectorAll: () => [], reportValidity: () => true,
  async emit(name) { for (const fn of this.events[name] || []) await fn({ target: this, currentTarget: this }); },
  click() { return this.emit('click'); },
} ]));
const player = elements.get('player');
const tabs = ['servers', 'audio', 'advanced', 'playback', 'recordings', 'logs'].map((name, index) => ({
  ...elements.get('playButton'), dataset: { tab: name }, attrs: {}, events: {},
  classList: { contains: () => index === 0, add() {}, remove() {} },
  focus() { this.focused = true; },
}));
const panels = new Map(tabs.map(tab => [tab.dataset.tab, {
  ...elements.get('playButton'), attrs: {}, events: {},
}]));
Object.assign(player, {
  paused: true, ended: false, muted: false, volume: 1, currentTime: 0, currentSrc: 'stream', readyState: 4,
  seekable: { length: 1, start: () => 100, end: () => 1900 },
  canPlayType: () => '',
  async play() { this.paused = false; await this.emit('playing'); },
  pause() { this.paused = true; return this.emit('pause'); },
});
class Hls {
  static isSupported() { return true; }
  constructor(config) { this.config = config; }
  loadSource() {} attachMedia() {} destroy() {}
}
const context = vm.createContext({
  document: { getElementById(id) { assert(elements.has(id), `Missing ${id}`); return elements.get(id); },
    querySelectorAll: selector => selector === '.tab' ? tabs : selector === '.tab-panel' ? [...panels.values()] : [],
    querySelector: selector => panels.get(selector.match(/data-panel="([^"]+)"/)[1]),
    body: { classList: { add() {}, remove() {} } } },
  window: { Hls, localStorage: { getItem: () => null, setItem() {} }, requestAnimationFrame: () => 1, addEventListener() {} },
  performance: { now: () => 20000 }, setInterval() {}, setTimeout() {},
  fetch: async () => ({ ok: true, status: 200, json: async () => ({ state: 'connected', config: {}, files: [], servers: [], output: [] }) }),
});
(async () => {
  vm.runInContext(fs.readFileSync('web/app.js', 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tabs[0].attrs['aria-selected'], 'true');
  assert.equal(tabs[1].tabIndex, -1);
  assert.equal(panels.get('audio').attrs['aria-labelledby'], 'tab-audio');
  tabs[0].events.keydown[0]({ key: 'ArrowRight', preventDefault() {} });
  assert(tabs[1].focused);
  assert.equal(tabs[1].attrs['aria-selected'], 'true');
  assert.equal(tabs[0].attrs['aria-selected'], 'false');
  assert.equal(elements.get('configForm').dataset.activeTab, 'audio');
  await elements.get('playButton').click();
  assert(!player.paused);
  assert.equal(elements.get('playButton').attrs['aria-label'], 'Pausar');
  const timeline = elements.get('historySeek');
  timeline.value = '900';
  await timeline.emit('change');
  assert.equal(player.currentTime, 1000);
  assert.equal(vm.runInContext('hls.config.liveMaxLatencyDuration', context), Infinity);
  assert.equal(elements.get('liveLabel').textContent, 'VOLTAR AO VIVO');
  const speed = elements.get('playbackSpeed');
  for (const rate of ['1.5', '2', '3']) {
    speed.value = rate;
    await speed.emit('change');
    assert.equal(player.playbackRate, Number(rate));
    await timeline.emit('change');
    assert.equal(player.playbackRate, Number(rate));
  }
  player.currentTime = 1898;
  await player.emit('timeupdate');
  assert.equal(player.playbackRate, 1);
  assert.equal(speed.value, '1');
  timeline.value = '900';
  await timeline.emit('change');
  speed.value = '2';
  await speed.emit('change');
  await elements.get('goLiveButton').click();
  assert.equal(player.playbackRate, 1);
  assert.equal(speed.value, '1');
  assert.equal(player.currentTime, 1898);
  assert.equal(elements.get('liveLabel').textContent, 'AO VIVO');
  await elements.get('playButton').click();
  assert(player.paused);
  assert.equal(vm.runInContext('hls.config.liveMaxLatencyDuration', context), Infinity);
  assert.notEqual(elements.get('liveLabel').textContent, 'AO VIVO');
  await elements.get('muteButton').click();
  assert(player.muted);
  elements.get('playerVolume').value = '35';
  await elements.get('playerVolume').emit('input');
  assert(!player.muted);
  assert.equal(player.volume, 0.35);
  speed.value = '3';
  await speed.emit('change');
  await elements.get('reloadButton').click();
  assert.equal(player.playbackRate, 1);
  assert.equal(speed.value, '1');
  vm.runInContext('connectionState = "auth_error"', context);
  await elements.get('goLiveButton').click();
  assert.notEqual(elements.get('liveLabel').textContent, 'AO VIVO');
  player.currentTime = 1300;
  elements.get('audioTimeline').events.wheel[0]({ deltaY: -80, clientX: 150, preventDefault() {} });
  assert.match(elements.get('zoomLabel').textContent, /10 min/);
  assert.equal(Number(timeline.max), 600);
  timeline.value = '100';
  await timeline.emit('change');
  assert(player.currentTime >= 100 && player.currentTime <= 1900);
  elements.get('audioTimeline').events.wheel[0]({ deltaY: 80, clientX: 150, preventDefault() {} });
  assert.equal(Number(timeline.max), 1800);
  elements.get('audioTimeline').events.touchstart[0]({ touches: [{clientX: 0, clientY: 0}, {clientX: 100, clientY: 0}] });
  elements.get('audioTimeline').events.touchmove[0]({ touches: [{clientX: 0, clientY: 0}, {clientX: 140, clientY: 0}], preventDefault() {} });
  assert.equal(Number(timeline.max), 600);
  elements.get('audioTimeline').events.touchend[0]();
  const originalFetch = context.fetch;
  context.fetch = async () => { throw new Error('Servidor indisponível'); };
  // Supply the field values a browser initializes as strings.
  for (const element of elements.values()) element.value = String(element.value);
  await elements.get('configForm').events.submit[0]({ preventDefault() {} });
  assert.match(elements.get('subtitle').textContent, /Não foi possível salvar: Servidor indisponível/);
  assert.equal(elements.get('saveButton').disabled, false);
  context.fetch = originalFetch;
  console.log('Player: initialization, play/pause, history, go-live, volume/mute and offline state OK');
})().catch(error => { console.error(error); process.exitCode = 1; });
