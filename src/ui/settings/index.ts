/** Settings, as a panel that opens over anything. Every change applies at once. */
import type { Code, Side } from '../../input/actions.ts';
import { on } from '../../game/events.ts';
import { onTouch, weakDevice } from '../../game/device.ts';
import { defaultOptions } from '../../game/options.ts';
import { choosePreset, getOptions, store } from '../../game/settings.ts';
import { language, texts } from '../texts/index.ts';
import { KeyTable, readLayout } from './keys.ts';
import { choice, h, perDevice, range, row, switchRow, toggle, type Row } from './rows.ts';

export const TABS = ['controls', 'picture', 'sound', 'comfort', 'data'] as const;
export type Tab = (typeof TABS)[number];

export interface SettingsHooks {
  relearn(): void;
  /** Deletes everything saved and starts from fresh options. */
  wipe(): void;
  /** Waits for one press. Resolves to null when it was cancelled. */
  capture(side: Side, signal: AbortSignal): Promise<Code | null>;
  /** Name of the connected gamepad, null when none has shown up. */
  padName(): string | null;
}

export class SettingsScreen {
  private readonly hooks: SettingsHooks;
  private readonly dialog = h('dialog', { id: 'settings', 'aria-labelledby': 'settings-name' });
  private readonly voice = h('div', { class: 'unseen', role: 'status' });
  private readonly closing = new Set<() => void>();
  private tab: Tab = 'controls';
  private shownLanguage = '';
  private panel = h('div');
  private rows: Row[] = [];
  private keys: KeyTable | null = null;
  private moving = false;

  constructor(hooks: SettingsHooks) {
    this.hooks = hooks;
    document.body.append(this.dialog);
    void readLayout().then(() => { if (this.isOpen) this.build(); });
    // Flight keys listen on the whole page and must not hear what happens here.
    for (const type of ['keydown', 'keyup']) this.dialog.addEventListener(type, (event) => event.stopPropagation());
    this.dialog.addEventListener('cancel', (event) => { if (this.keys?.capturing) event.preventDefault(); });
    // The bumpers of a gamepad, from src/input/menu.ts.
    this.dialog.addEventListener('tabstep', (event) => this.nextTab((event as CustomEvent<number>).detail));
    this.dialog.addEventListener('close', () => {
      if (this.moving) return;
      this.keys?.stop();
      for (const listener of this.closing) listener();
    });
    on('options', () => {
      if (!this.isOpen) return;
      if (language() !== this.shownLanguage) this.build(); else this.sync();
    });
    for (const type of ['gamepadconnected', 'gamepaddisconnected']) addEventListener(type, () => { if (this.isOpen) this.sync(); });
    document.addEventListener('fullscreenchange', () => { if (this.isOpen) this.raise(); });
  }

  get isOpen(): boolean { return this.dialog.open; }

  open(tab: Tab = this.tab) {
    this.tab = tab;
    this.build();
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.querySelector<HTMLElement>('[role=tab][aria-selected=true]')!.focus();
  }

  close() { this.dialog.close(); }
  onClose(listener: () => void) { this.closing.add(listener); }

  /** Moves to the tab before (-1) or after (1), for gamepad bumpers. */
  nextTab(delta: number) {
    if (!this.keys?.capturing) this.select(TABS[(TABS.indexOf(this.tab) + delta + TABS.length) % TABS.length]);
  }

  private say(text: string) { this.voice.textContent = text; }
  private sync() { const options = getOptions(); for (const one of this.rows) one.sync(options); }

  private select(tab: Tab) {
    this.tab = tab;
    this.fill();
    this.panel.scrollTop = 0;
    for (const button of this.dialog.querySelectorAll<HTMLElement>('[role=tab]')) {
      const chosen = button.dataset.tab === tab;
      button.setAttribute('aria-selected', String(chosen));
      button.tabIndex = chosen ? 0 : -1;
      if (chosen) { button.focus(); button.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
  }

  /** Builds everything in the current language and keeps the player's place. */
  private build() {
    const t = texts().settings, focused = this.dialog.contains(document.activeElement) ? document.activeElement!.id : '', { scrollTop } = this.panel;
    this.shownLanguage = this.dialog.lang = language();
    const tabs = TABS.map((tab) => h('button', {
      type: 'button', role: 'tab', id: `tab-${tab}`, 'data-tab': tab, 'aria-controls': 'settings-panel', 'aria-selected': String(tab === this.tab), tabindex: tab === this.tab ? 0 : -1,
      click: () => this.select(tab),
    }, t.tabs[tab]));
    const list = h('div', {
      role: 'tablist', 'aria-labelledby': 'settings-name',
      keydown: (event) => {
        const { key } = event as KeyboardEvent, at = TABS.indexOf(this.tab);
        const to = key === 'ArrowDown' || key === 'ArrowRight' ? at + 1 : key === 'ArrowUp' || key === 'ArrowLeft' ? at - 1 : key === 'Home' ? 0 : key === 'End' ? TABS.length - 1 : null;
        if (to === null) return;
        event.preventDefault();
        this.select(TABS[(to + TABS.length) % TABS.length]);
      },
    }, ...tabs);
    this.panel = h('div', { id: 'settings-panel', role: 'tabpanel' });
    this.dialog.replaceChildren(h('div', { class: 'frame' }, h('h2', { id: 'settings-name' }, t.title), list, this.panel,
      h('div', { class: 'finish' }, h('button', { type: 'button', class: 'button main', id: 'settings-done', click: () => this.close() }, t.done))), this.voice);
    this.fill();
    this.panel.scrollTop = scrollTop;
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  }

  private fill() {
    this.keys?.stop(); this.keys = null;
    this.rows = this[this.tab]();
    this.panel.setAttribute('aria-labelledby', `tab-${this.tab}`);
    this.panel.replaceChildren(...this.rows.map(({ node }) => node));
    this.sync();
  }

  private controls(): Row[] {
    const t = texts().settings, { percent } = t;
    this.keys = new KeyTable({ capture: this.hooks.capture, padName: this.hooks.padName, say: (text) => this.say(text) });
    const held = [[false, t.hold], [true, t.toggle]] as const;
    return [
      this.presets(), this.keys,
      title(t.steering),
      choice('assist', t.assist, [['full', t.assist.full], ['some', t.assist.some], ['none', t.assist.none]]),
      toggle('landingMark', t.landingMark), toggle('restartHold', t.restartHold),
      choice('flapToggle', t.flapMode, held), choice('diveToggle', t.diveMode, held),
      choice('keyTurn', t.keyTurn, [['soft', t.keyTurn.soft], ['medium', t.keyTurn.medium], ['sharp', t.keyTurn.sharp]]),
      toggle('mouseSteer', t.mouseSteer),
      range('mouseSpeed', t.mouseSpeed, percent, 25, 300), range('stickSpeed', t.stickSpeed, percent, 25, 300), range('deadZone', t.deadZone, percent, 5, 40, 1),
      perDevice('invertClimb', t.invertClimb, t.devices), perDevice('invertTurn', t.invertTurn, t.devices),
      title(t.touchTitle),
      range('touchSize', t.touchSize, percent, 80, 160), choice('touchHand', t.touchHand, [['left', t.touchHand.left], ['right', t.touchHand.right]]),
    ];
  }

  /** Plain buttons, not radios: an arrow key must not wipe out somebody's own keys. */
  private presets(): Row {
    const t = texts().settings.presets, names = ['simple', 'classic', 'expert'] as const;
    const text = ([name, note]: string[]) => [h('strong', {}, name), h('small', {}, note)];
    const buttons = names.map((name) => h('button', { type: 'button', id: `preset-${name}`, click: () => choosePreset(name) }, ...text(t[name])));
    const custom = h('p', { class: 'own' }, ...text(t.custom));
    return {
      node: h('section', { class: 'presets' }, h('h3', {}, t.title), h('div', {}, ...buttons), custom),
      sync({ preset }) {
        buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(names[i] === preset)));
        custom.hidden = preset !== 'custom';
      },
    };
  }

  private picture(): Row[] {
    const t = texts().settings;
    const rows = [
      choice('quality', t.quality, [['auto', t.quality.auto], ['low', t.quality.low], ['medium', t.quality.medium], ['high', t.quality.high]]),
      choice('frameLimit', t.frameLimit, [[30, '30'], [60, '60'], [0, t.frameLimit.screen]]),
      choice('download', t.download, [['saver', t.download.saver], ['normal', t.download.normal], ['full', t.download.full]]),
      choice('cameraDistance', t.cameraDistance, [['near', t.cameraDistance.near], ['normal', t.cameraDistance.normal], ['far', t.cameraDistance.far]]),
      toggle('closeUps', t.closeUps),
    ];
    // Not saved: only the browser knows, and it wants a press each time.
    if (document.fullscreenEnabled) {
      rows.push(switchRow('set-full-screen', t.fullScreen, () => document.fullscreenElement !== null, (wanted) => {
        const done = wanted ? document.documentElement.requestFullscreen() : document.exitFullscreen();
        done.catch(() => this.sync());
      }));
    }
    return rows;
  }

  private sound(): Row[] {
    const t = texts().settings;
    return [
      range('volume', t.volume, t.percent), range('music', t.music, t.percent), range('city', t.city, t.percent),
      range('pigeon', t.pigeon, t.percent), range('voices', t.voices, t.percent),
      toggle('muted', t.muted), toggle('muteHidden', t.muteHidden),
    ];
  }

  private comfort(): Row[] {
    const t = texts().settings;
    return [
      choice('textSize', t.textSize, ([1, 1.25, 1.5, 2] as const).map((size) => [size, t.percent(size * 100)] as const)),
      choice('motion', t.motion, [['system', t.motion.system], ['on', t.motion.on], ['off', t.motion.off]]),
      range('shake', t.shake, t.percent), range('tilt', t.tilt, t.percent),
      toggle('movingMenu', t.movingMenu), toggle('subtitles', t.subtitles), toggle('contrast', t.contrast),
    ];
  }

  private data(): Row[] {
    const t = texts().settings;
    return [
      choice('language', t.language, [['auto', t.language.auto], ['cs', 'Čeština'], ['en', 'English']]),
      this.deed('relearn', [t.relearn], () => { this.hooks.relearn(); return t.relearnDone; }),
      this.deed('reset', t.reset, () => {
        // The language stays, or the player could face a screen they cannot read.
        store({ ...defaultOptions(onTouch(), weakDevice()), language: getOptions().language });
        return t.resetDone;
      }),
      this.deed('wipe', t.wipe, () => { this.hooks.wipe(); return texts().settings.wipeDone; }, { ask: t.wipeAsk, yes: t.wipeYes, no: t.wipeNo }),
      this.credits(),
    ];
  }

  /** A button that does something at once, or asks first right where it stands. */
  private deed(id: string, [name, note]: string[], act: () => string, question?: { ask: string; yes: string; no: string }): Row {
    const answer = h('p', { class: 'answer' });
    const run = () => { const result = act(); document.getElementById(`do-${id}-answer`)?.replaceChildren(result); this.say(result); };
    const button = h('button', { type: 'button', class: 'button', id: `do-${id}`, click: () => { if (question) ask(question); else run(); } }, name);
    const close = () => { answer.replaceChildren(); button.focus(); };
    const ask = ({ ask, yes, no }: { ask: string; yes: string; no: string }) => {
      const keep = h('button', { type: 'button', class: 'button', id: `do-${id}-no`, click: close }, no);
      answer.replaceChildren(h('span', {}, ask), keep, h('button', { type: 'button', class: 'button', id: `do-${id}-yes`, click: () => { close(); run(); } }, yes));
      this.say(ask);
      keep.focus();
    };
    answer.id = `do-${id}-answer`;
    return row(h('div', { class: 'deed' }, button, ...(note ? [h('small', {}, note)] : []), answer));
  }

  private credits(): Row {
    const t = texts(), c = t.credits;
    const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    return row(h('section', { class: 'credits' }, h('h3', {}, t.settings.credits), h('p', {},
      `${c.data} `, link('https://geoportalpraha.cz/data-a-sluzby/otevrena-data', '© IPR Praha'), ', ',
      link(`https://creativecommons.org/licenses/by/4.0/deed.${language()}`, 'CC BY 4.0'), `, ${c.changed}. ${c.map} `,
      link('https://www.openstreetmap.org/copyright', c.osm))));
  }

  /** Full screen puts the page above an open dialog, so open it again on top. */
  private raise() {
    const focused = document.activeElement?.id, { scrollTop } = this.panel;
    this.moving = true;
    this.dialog.close(); this.dialog.showModal();
    this.sync();
    this.panel.scrollTop = scrollTop;
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    setTimeout(() => { this.moving = false; }); // `close` arrives a moment later
  }
}

const title = (text: string): Row => row(h('h3', {}, text));
