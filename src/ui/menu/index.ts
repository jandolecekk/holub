/** The menu: film titles laid over one long shot. Somebody else directs the picture, this only says where to look. */
import type { ArchivedPage, Bird, BirdId, Career, Challenge, Edition, LookAt, Mission, MissionId, Mode, ScreenId } from '../../game/career-types.ts';
import { nearest, type Direction } from '../../input/menu.ts';
import { h } from '../settings/rows.ts';
import { language, texts } from '../texts/index.ts';
import { rank } from './ranks.ts';
import { day, sortAds, today } from './sort.ts';

export interface MenuHooks {
  fly(mode: Mode): void;
  show(screen: ScreenId, look?: LookAt): void;
  openSettings(): void;
  career(): Career;
  edition(): Edition;
  challenge(): Challenge | null;
  open(): MissionId[];
  birds: readonly Bird[];
  unlocked(id: BirdId): boolean;
  missions: readonly Mission[];
  best(): number;
  chooseBird(id: BirdId): void;
  share(kind: 'challenge' | 'page', index?: number): Promise<'shared' | 'copied' | 'failed'>;
  drawPage(canvas: HTMLCanvasElement, page: ArchivedPage, width: number): Promise<void>;
  savePage(page: ArchivedPage): void;
}

type Own = 'title' | 'daily' | 'tasks' | 'birds' | 'archive' | 'about';
const OWN: readonly ScreenId[] = ['title', 'daily', 'tasks', 'birds', 'archive', 'about'];
const ITEMS = ['daily', 'tasks', 'birds', 'archive', 'settings', 'about'] as const;
const ARROWS: Partial<Record<string, Direction>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** The newspaper has its wide layout from this many pixels, see src/ui/paper.ts. */
const PAGE_WIDTH = 760;

const locale = () => (language() === 'cs' ? 'cs-CZ' : 'en-GB');
const para = (text: string, name = '') => h('p', { class: name || false }, text);

export class Menu {
  private readonly hooks: MenuHooks;
  private readonly root = h('main', { id: 'menu', tabindex: -1, hidden: true });
  private readonly scene = h('div', { class: 'scene' });
  /** Stays in the page while screens change, or screen readers would miss what is written into it. */
  private readonly status = h('p', { id: 'menu-said', role: 'status', 'aria-live': 'polite' });
  private at: Own | null = null;
  /** The archived page that is open. A page and not a number, so a new edition cannot swap it. */
  private page: ArchivedPage | null = null;
  private bird: BirdId | null = null;
  /** `data-key` of what had the focus last, so it survives a new drawing. */
  private key = '';
  private shown = ''; private drawing = 0;

  constructor(hooks: MenuHooks) {
    this.hooks = hooks;
    this.root.append(this.scene);
    const footer = document.querySelector('body > footer');
    if (footer) {
      footer.before(this.root);
      // The credits belong to the picture and stay visible, so the menu ends above them, however large the text is.
      new ResizeObserver(() => document.documentElement.style.setProperty('--foot', `${footer.getBoundingClientRect().height + 16}px`)).observe(footer);
    } else document.body.append(this.root);
    // Outside the menu, which scrolls and is a container, so it can sit in the pigeon's half.
    this.root.after(this.status);

    this.root.addEventListener('keydown', (event) => this.keyDown(event));
    this.root.addEventListener('focusin', ({ target }) => { this.key = (target as HTMLElement).dataset.key ?? this.key; });
    // Settings lie over the menu. If the words changed meanwhile, the button that opened them is a new one.
    document.addEventListener('close', () => {
      if (this.at && !document.querySelector('dialog[open]') && (!document.activeElement || document.activeElement === document.body)) this.focus(this.key);
    }, true);
    let width = innerWidth;
    addEventListener('resize', () => { if (this.page && innerWidth !== width) void this.print(); width = innerWidth; });
  }

  get screen(): ScreenId | null { return this.at; }

  open(screen: ScreenId = 'title') {
    if (screen === 'settings') { this.go('title', 'settings'); this.settings(); return; }
    // The pause and the newspaper are not drawn here.
    if (!OWN.includes(screen)) { this.close(); return; }
    this.shown = '';
    this.go(screen as Own);
  }

  close() {
    this.at = null; this.page = null; this.shown = ''; this.drawing++;
    this.root.hidden = true;
    this.scene.replaceChildren(); this.say('');
  }

  /** One step back. False on the title, where there is nowhere to go. */
  back(): boolean {
    if (this.page) {
      const index = this.hooks.career().archive.indexOf(this.page);
      this.go('archive', `page-${Math.max(0, index)}`);
      return true;
    }
    if (!this.at || this.at === 'title') return false;
    this.go('title', this.at);
    return true;
  }

  /** Language, text size or the career changed: draw the same screen again. */
  refresh() {
    if (!this.at) return;
    const { scrollTop } = this.root, focused = this.root.contains(document.activeElement);
    if (this.page && !this.hooks.career().archive.includes(this.page)) this.page = null;
    this.draw();
    this.root.scrollTop = scrollTop;
    if (focused) this.focus(this.key);
  }

  private go(screen: Own, key = '', page: ArchivedPage | null = null) {
    if (screen !== 'birds') this.bird = null;
    this.at = screen; this.page = page;
    this.root.hidden = false;
    this.say('');
    this.draw();
    this.root.scrollTop = 0;
    this.scene.classList.remove('enter'); void this.scene.offsetWidth; this.scene.classList.add('enter');
    // Look first: focusing may then turn the camera to something closer. A window in the background gets no focus events at all.
    this.look();
    this.focus(key, !key);
  }

  private draw() {
    const screen = this.at!;
    this.root.dataset.screen = this.page ? 'page' : screen;
    const parts = { title: this.title, daily: this.daily, tasks: this.tasks, birds: this.loft, archive: this.page ? this.sheet : this.archive, about: this.about }[screen].call(this);
    this.scene.replaceChildren(...parts);
    if (this.page) void this.print();
  }

  /** Focuses by key, or the first sensible thing on the screen. */
  private focus(key: string, stay = false) {
    const target = (key && this.scene.querySelector<HTMLElement>(`[data-key="${key}"]`))
      || this.scene.querySelector<HTMLElement>('[data-first]') || this.scene.querySelector<HTMLElement>('button') || this.root;
    target.focus({ preventScroll: stay });
  }

  private look(look?: LookAt) {
    if (!this.at) return;
    const now = JSON.stringify([this.at, look]);
    if (now === this.shown) return;
    this.shown = now;
    this.hooks.show(this.at, look);
  }

  private say(text: string) { this.status.textContent = text; }

  private settings() {
    this.shown = '';
    this.hooks.show('settings');
    this.hooks.openSettings();
  }

  private keyDown(event: KeyboardEvent) {
    // The flight keys block Space and arrows on the whole page. Buttons need them.
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') { event.preventDefault(); if (!event.repeat) this.back(); return; }
    const way = ARROWS[event.key], from = document.activeElement;
    if (!way || !from || from === this.root) return;
    const others = [...this.scene.querySelectorAll<HTMLElement>('button, a[href]')].filter((one) => one !== from && one.getClientRects().length > 0);
    const found = nearest(from.getBoundingClientRect(), others.map((one) => one.getBoundingClientRect()), way);
    // Nothing further that way: the arrow scrolls, as anywhere else.
    if (found >= 0) { event.preventDefault(); others[found].focus(); }
  }

  // Building blocks

  private button(key: string, text: string, click: () => void, more: Record<string, string | boolean> = {}) {
    return h('button', { type: 'button', class: 'button', 'data-key': key, click, ...more }, text);
  }

  private deeds(...buttons: HTMLElement[]) {
    return h('div', { class: 'deeds' }, ...buttons, this.button('back', texts().menu.back, () => this.back(), { 'data-back': true }));
  }

  private heading(text: string) { return h('h1', {}, text); }

  /** A small ad cut out of the paper. Focusing it turns the camera to its place. */
  private ad(mission: Mission, done: boolean, first = false) {
    const words = texts().missions[mission.id], show = () => this.look({ place: mission.place });
    return h('li', {}, h('button', { type: 'button', class: 'ad', 'data-key': `ad-${mission.id}`, 'data-first': first, focus: show, click: show },
      h('span', { class: 'cut' },
        h('strong', {}, words.name), h('span', { class: 'words' }, words.ad), h('span', { class: 'terms' }, words.condition),
        ...(done ? [h('span', { class: 'stamp' }, texts().menu.stamp)] : []))));
  }

  private secret(mission: Mission) {
    const t = texts().menu.tasks;
    return h('li', {}, h('button', { type: 'button', class: 'ad', 'data-key': `ad-${mission.id}`, focus: () => this.look(), click: () => this.say(t.secretAsk) },
      h('span', { class: 'cut' }, h('strong', {}, t.secret), h('span', { class: 'terms' }, t.secretText))));
  }

  // Screens

  private title(): Node[] {
    const t = texts(), career = this.hooks.career(), best = this.hooks.best(), dare = this.hooks.challenge();
    const place = (id: MissionId | undefined) => ({ place: this.hooks.missions.find((one) => one.id === id)?.place ?? null });
    const looks: Partial<Record<(typeof ITEMS)[number], () => LookAt>> = {
      daily: () => place(this.hooks.edition().missions[0]), tasks: () => place(this.hooks.open()[0]), birds: () => ({ bird: career.bird }),
    };
    const items = ITEMS.map((id) => {
      const look = () => this.look(looks[id]?.());
      const click = (event: Event) => {
        if (id !== 'settings') { this.go(id); return; }
        // Safari does not focus a clicked button, and the dialog gives the focus back to whatever had it.
        (event.currentTarget as HTMLElement).focus();
        this.settings();
      };
      return h('li', {}, h('button', { type: 'button', class: 'button', 'data-key': id, focus: look, pointerenter: look, click }, t.menu.items[id]));
    });
    const plain = () => this.look();
    return [
      h('h1', { lang: 'cs' }, 'Holub ', h('span', {}, 'nad Prahou')),
      ...(career.rounds === 0 ? [para(t.title.lead)] : []),
      h('button', { type: 'button', class: 'button main', 'data-key': 'fly', 'data-first': true, focus: plain, pointerenter: plain, click: () => this.hooks.fly('free') }, t.title.start),
      ...(dare ? [h('div', { class: 'dare' }, para(t.menu.challenge(dare.score)), this.button('dare', t.menu.accept, () => this.hooks.fly('challenge')))] : []),
      h('nav', { 'aria-label': t.menu.nav }, h('ul', {}, ...items)),
      ...(best > 0 ? [para(t.menu.best(best, t.titles.names[rank(best).index]), 'best')] : []),
    ];
  }

  private daily(): Node[] {
    const t = texts(), d = t.menu.daily, edition = this.hooks.edition(), { best, done } = today(this.hooks.career(), edition), bird = t.birds[edition.bird];
    const ads = edition.missions.flatMap((id) => this.hooks.missions.filter((one) => one.id === id));
    return [
      this.heading(t.menu.items.daily),
      para(`${day(edition.date, locale())}, ${d.issue(edition.number)}`, 'date'),
      para(d.lead),
      h('h2', {}, d.bird(bird.name)),
      h('dl', {}, h('dt', {}, t.menu.birds.strength), h('dd', {}, bird.strength), h('dt', {}, t.menu.birds.weakness), h('dd', {}, bird.weakness)),
      para(t.surprises[edition.surprise]),
      h('h2', {}, d.ads),
      h('ul', { class: 'ads' }, ...ads.map((one) => this.ad(one, done.includes(one.id)))),
      para(best > 0 ? d.best(best) : d.unflown, 'best'),
      this.deeds(
        this.button('fly', d.fly, () => this.hooks.fly('daily'), { class: 'button main', 'data-first': true }),
        ...(best > 0 ? [this.button('challenge', d.dare, () => void this.share('challenge'))] : [])),
    ];
  }

  private tasks(): Node[] {
    const t = texts(), k = t.menu.tasks, { missions } = this.hooks, { open, hidden, done } = sortAds(missions, this.hooks.open(), this.hooks.career());
    const section = (title: string, ads: HTMLElement[], name = '') => (ads.length ? [h('h2', {}, title), h('ul', { class: `ads ${name}` }, ...ads)] : []);
    return [
      this.heading(t.menu.items.tasks),
      para(k.progress(done.length, missions.length), 'best'),
      para(done.length === missions.length ? k.all : k.lead),
      ...section(k.open, open.map((one, i) => this.ad(one, false, i === 0)), 'large'),
      ...section(k.hidden, hidden.map((one) => this.secret(one))),
      ...section(k.done, done.map((one) => this.ad(one, true))),
      this.deeds(this.button('fly', t.title.start, () => this.hooks.fly('free'), { class: 'button main' })),
    ];
  }

  private loft(): Node[] {
    const t = texts(), b = t.menu.birds, chosen = this.hooks.career().bird, shown = this.bird ?? chosen;
    const items = this.hooks.birds.map(({ id, unlock }) => {
      const words = t.birds[id], free = this.hooks.unlocked(id), note = id === chosen ? b.chosen : free ? '' : b.locked;
      const show = () => this.look({ bird: id });
      const terms = unlock === 'meals' ? b.meals : unlock === 'all' ? b.all : unlock ? b.mission(t.missions[unlock].name) : '';
      const facts = free ? [[b.strength, words.strength], [b.weakness, words.weakness]] : [[b.condition, terms]];
      const details = h('div', { class: 'details', id: `bird-${id}`, hidden: id !== shown },
        h('dl', {}, ...facts.flatMap(([name, value]) => [h('dt', {}, name), h('dd', {}, value)])),
        ...(free && id !== chosen ? [this.button(`choose-${id}`, b.choose, () => this.choose(id), { 'aria-label': `${b.choose}: ${words.name}` })] : []));
      const name = h('button', {
        type: 'button', class: 'button', 'data-key': `bird-${id}`, 'data-first': id === chosen, 'aria-expanded': String(id === shown), 'aria-controls': `bird-${id}`,
        focus: () => { this.unfold(id); show(); },
        // Safari does not focus a clicked button.
        click: (event) => (event.currentTarget as HTMLElement).focus(),
      }, words.name, ...(note ? [h('small', {}, note)] : []));
      return h('li', { class: free ? false : 'locked' }, name, details);
    });
    return [this.heading(t.menu.items.birds), h('ul', { class: 'loft' }, ...items), this.deeds()];
  }

  /** Shows the details of one bird and folds the others. */
  private unfold(id: BirdId) {
    this.bird = id;
    for (const { id: other } of this.hooks.birds) {
      const details = this.scene.querySelector<HTMLElement>(`#bird-${other}`);
      if (details) details.hidden = other !== id;
      this.scene.querySelector(`[data-key="bird-${other}"]`)?.setAttribute('aria-expanded', String(other === id));
    }
  }

  private choose(id: BirdId) {
    this.hooks.chooseBird(id);
    this.bird = id; this.key = `bird-${id}`;
    this.refresh();
    this.focus(this.key);
    this.say(texts().menu.birds.now(texts().birds[id].name));
  }

  private archive(): Node[] {
    const t = texts(), a = t.menu.archive, { archive } = this.hooks.career();
    if (!archive.length) {
      return [this.heading(a.empty), para(a.emptyText), this.deeds(this.button('fly', t.title.start, () => this.hooks.fly('free'), { class: 'button main', 'data-first': true }))];
    }
    const papers = archive.map((page, i) => h('li', {}, h('button', { type: 'button', class: 'front', 'data-key': `page-${i}`, 'data-first': i === 0, click: () => this.go('archive', 'save', page) },
      h('span', { class: 'cut' },
        h('span', { class: 'terms' }, `${day(page.date, locale(), false)}, ${t.menu.points(page.score)}${page.record ? `, ${a.record}` : ''}`),
        h('strong', { lang: page.language }, page.page.headline)))));
    return [this.heading(t.menu.items.archive), para(a.lead), h('ul', { class: 'pile' }, ...papers), this.deeds()];
  }

  private sheet(): Node[] {
    const t = texts(), a = t.menu.archive, page = this.page!, { headline, lead, paragraphs, caption } = page.page;
    return [
      h('h1', { class: 'unseen' }, day(page.date, locale())),
      h('div', { class: 'print' }, h('canvas', { 'aria-hidden': 'true' }),
        h('article', { class: 'unseen', lang: page.language }, h('h2', {}, headline), ...[lead, ...paragraphs, caption].map((text) => para(text)), para(t.menu.points(page.score)))),
      this.deeds(
        this.button('save', a.save, () => this.hooks.savePage(page), { 'data-first': true }),
        this.button('share', a.share, () => void this.share('page', this.hooks.career().archive.indexOf(page)))),
    ];
  }

  private async print() {
    const turn = ++this.drawing, page = this.page, frame = this.scene.querySelector<HTMLElement>('.print');
    if (!page || !frame) return;
    // Drawn aside, so a slow older drawing never lands on a newer one.
    const canvas = h('canvas', { 'aria-hidden': 'true' });
    try {
      await this.hooks.drawPage(canvas, page, Math.min(PAGE_WIDTH, frame.clientWidth));
      if (turn === this.drawing) frame.querySelector('canvas')?.replaceWith(canvas);
    } catch {
      if (turn !== this.drawing) return;
      // The words are there anyway, so show them instead of the picture.
      frame.querySelector('canvas')?.remove();
      frame.querySelector('article')?.classList.remove('unseen');
      this.say(texts().menu.archive.failed);
    }
  }

  private async share(kind: 'challenge' | 'page', index?: number) {
    const screen = this.at, page = this.page;
    this.say('');
    const result = await this.hooks.share(kind, index).catch(() => 'failed' as const);
    if (this.at === screen && this.page === page) this.say(texts().menu.share[result]);
  }

  private about(): Node[] {
    const t = texts(), a = t.menu.about, c = t.credits;
    const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    return [
      this.heading(t.menu.items.about),
      para(a.lead), para(a.paper), para(a.memory),
      h('h2', {}, a.data),
      h('p', {}, `${c.data} `, link('https://geoportalpraha.cz/data-a-sluzby/otevrena-data', '© IPR Praha'), ', ',
        link(`https://creativecommons.org/licenses/by/4.0/deed.${language()}`, 'CC BY 4.0'), `, ${c.changed}. ${c.map} `,
        link('https://www.openstreetmap.org/copyright', c.osm), `. ${a.dataText}`),
      h('h2', {}, a.made),
      h('p', {}, `${a.people} `, link('https://static.makehumancommunity.org/about/license.html', 'MakeHuman'), `, ${a.free}. ${a.props} `,
        link('https://polyhaven.com/license', 'Poly Haven'), `, ${a.free}. ${a.stone} `, link('https://ambientcg.com', 'ambientCG'), ` ${a.and} Poly Haven, ${a.free}. ${a.engine} `, link('https://threejs.org', 'three.js'), ', MIT.'),
      h('p', {}, `${a.statues} `, link('https://zenodo.org/records/21646406', a.xavier), ` ${a.and} `, link('https://zenodo.org/records/21489222', a.anthony), ', ',
        link('https://www.noe-3d.at', 'www.noe-3d.at'), ', ', link(`https://creativecommons.org/licenses/by/4.0/deed.${language()}`, 'CC BY 4.0'), `, ${c.changed}. ${a.nepomuk} `,
        link('https://zenodo.org/records/21569632', 'www.noe-3d.at'), `, ${a.free}. ${a.standIns}`),
      para(a.own),
      // data-slot="repository": the link to the code comes here once the repository is public.
      this.deeds(),
    ];
  }
}
