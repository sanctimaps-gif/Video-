// Rendu image par image dans le navigateur, sans capture d'écran.
//
// Chaque image de la vidéo est composée à partir de la page SanctiMaps du cadre :
//   1. la carte (SVG) est sérialisée avec ses styles calculés et dessinée —
//      quelques millisecondes ;
//   2. ce qui est posé dessus (fil d'Ariane, légende, fiche, panneau) est
//      rasterisé par modern-screenshot, seulement quand cela a changé.
// Chaque image est rangée aussitôt sur l'appareil (JPEG, IndexedDB) : si iOS
// met la page en pause ou la ferme, rien n'est perdu et le rendu reprend là où
// il s'était arrêté. Le MP4 (H.264, 30 images/s exactement, mp4-muxer) est
// assemblé à la fin à partir de ces images, par ``encodeJob``.
import { createContext, destroyContext, domToCanvas } from './vendor/modern-screenshot.mjs';
import { ArrayBufferTarget, Muxer } from './vendor/mp4-muxer.mjs';
import { audioConfig, encodeAudio, placeClips, soundtrack } from './son.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escText = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'stroke-linejoin', 'stroke-linecap', 'opacity', 'display', 'visibility', 'font-family', 'font-size', 'font-weight',
  'font-style', 'letter-spacing', 'paint-order', 'text-anchor', 'dominant-baseline', 'vector-effect', 'filter',
  'color', 'stop-color'];
const TRANSPARENT = ['html', 'body', '.app', '.workspace', '#stage', '.stage', '#map-host'];

export function canRender() {
  return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';
}

// H.264 d'abord : c'est ce que lisent les iPhone, Photos et tous les réseaux
// sociaux. VP9 seulement si le navigateur n'a pas d'encodeur H.264.
async function pickCodec(width, height, fps) {
  const candidates = [
    ...['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640033'].map((codec) => ({ codec, mux: 'avc', avc: { format: 'avc' } })),
    { codec: 'vp09.00.40.08', mux: 'vp9' },
  ];
  for (const c of candidates) {
    const config = { codec: c.codec, width, height, bitrate: 8_000_000, framerate: fps, ...(c.avc ? { avc: c.avc } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, mux: c.mux }; } catch { /* suivant */ }
  }
  return null;
}

/** Réduit une image à ``max`` pixels de côté ; ``null`` si ce n'est pas possible. */
async function shrink(blob, max) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && blob.size < 12000) { bmp.close(); return null; }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    const url = c.toDataURL(/png|gif|svg/.test(blob.type) ? 'image/png' : 'image/jpeg', 0.85);
    c.width = 0; c.height = 0;
    return url;
  } catch { return null; }
}

function untilVisible() {
  return new Promise((resolve) => {
    if (!document.hidden) return resolve();
    const on = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', on); resolve(); } };
    document.addEventListener('visibilitychange', on);
  });
}

function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("image non enregistrée"))), 'image/jpeg', quality));
}

/** Charge une image ; si le décodage échoue (page suspendue), essaie à l'ancienne. */
async function loadImage(url) {
  const img = new Image(); img.src = url;
  try { await img.decode(); return img; } catch { /* repli */ }
  const again = new Image();
  await new Promise((resolve, reject) => { again.onload = resolve; again.onerror = () => reject(new Error('carte non dessinée')); again.src = url; });
  return again;
}

export class FrameRenderer {
  /**
   * ``store(batch, thumb)`` range un lot d'images ``{ i, blob }`` ; ``skip``
   * images sont seulement comptées (reprise d'un rendu interrompu : elles sont
   * déjà rangées).
   */
  /**
   * ``light`` : mode allégé, pour un téléphone à court de mémoire — le calque
   * d'interface (la « photo » de la page) est pris à demi-résolution.
   */
  /**
   * ``maxFrames`` : plafond de la vidéo. Au-delà, plus aucune image n'est
   * filmée et ``onLimit()`` prévient le studio, qui arrête le scénario : la
   * vidéo se termine toujours, même si une action traîne.
   */
  constructor(iframe, { width, height, fps = 30, store, skip = 0, thumbAt = 0, quality = 0.86, light = false, maxFrames = Infinity }) {
    this.iframe = iframe; this.width = width; this.height = height; this.fps = fps; this.light = light; this.maxFrames = maxFrames;
    // Mémoire gardée pour les images de la carte (en caractères de data: URL).
    this.imageBudget = light ? 10e6 : 24e6; this.imageChars = 0;
    this.mapDirty = true; this.mapAge = 0; this.mapRenders = 0;
    this.store = store; this.skip = skip; this.quality = quality; this.batch = []; this.bytes = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width; this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.styleCache = new Map(); this.images = new Map();
    this.dirty = true; this.overlay = null; this.frames = 0; this.thumb = null; this.thumbAt = thumbAt; this.overlayRenders = 0; this.mapMs = 0; this.overlayMs = 0;
    // Caméra virtuelle : jamais plus de ~2 s immobile (voir ``camera``).
    this.cam = { k: 1, fx: 0.5, fy: 0.5, from: null, at: 0, still: 0, cut: 0, cuts: 0 };
    this.maxStill = Math.round(fps * 2);
  }
  get D() { return this.iframe.contentDocument; }

  async start() {
    const D = this.D;
    this.scale = this.width / D.documentElement.clientWidth;
    this.overlayScale = this.scale * (this.light ? 0.5 : 1);
    // Tout changement hors de la carte rend le calque d'interface périmé.
    // La carte, elle, n'est redessinée que si elle a changé (ou si un de ses
    // parents a changé : thème, mode) : la sérialiser et la décoder à chaque
    // image saturait la mémoire de l'iPhone, qui rechargeait alors la page.
    this.observer = new this.iframe.contentWindow.MutationObserver((list) => this.noteMutations(list));
    this.observer.observe(D.documentElement, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
    this.context = await createContext(D.documentElement, {
      width: D.documentElement.clientWidth, height: D.documentElement.clientHeight, scale: this.overlayScale,
      filter: (node) => this.keep(node),
      fetch: { requestInit: { mode: 'cors' } },
    });
    // Une seule toile pour le calque d'interface, réutilisée à chaque rendu.
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.width = Math.floor(D.documentElement.clientWidth * this.overlayScale);
    this.overlayCanvas.height = Math.floor(D.documentElement.clientHeight * this.overlayScale);
    this.context.reuseCanvas = this.overlayCanvas;
  }

  /**
   * Ce que le calque d'interface doit cloner. La carte est dessinée à part ; les
   * listes (recherche, saint du jour, « N saints ici ») peuvent compter des
   * milliers de lignes, dont seules celles visibles à l'écran sont gardées.
   */
  noteMutations(list, overlay = true) {
    const svg = this.D.querySelector('svg.map');
    for (const m of list) {
      // Les fonds rendus transparents le temps de la photo de l'interface : rien n'a changé.
      if (this.tweaked?.has(m.target) && m.type === 'attributes' && m.attributeName === 'style') continue;
      // Le site réécrit souvent un attribut avec la même valeur (classe, « hidden »,
      // data-tiles à chaque tuile) : rien n'a changé à l'écran.
      if (m.type === 'attributes' && m.target.getAttribute(m.attributeName) === m.oldValue) continue;
      // Un repère de la carte retiré depuis (le site les recrée en se déplaçant) reste un changement de carte.
      const inMap = svg && (svg.contains(m.target) || (!m.target.isConnected && m.target.namespaceURI === SVG_NS));
      if (!svg || inMap || m.target.contains?.(svg)) this.mapDirty = true;
      if (overlay && !inMap) this.dirty = true;
    }
  }

  keep(node) {
    if (node.nodeType !== 1) return true;
    if (['NOSCRIPT', 'SCRIPT', 'TEMPLATE'].includes(node.tagName) || node.matches('svg.map')) return false;
    if (node.matches('.result, .picker__item, .detail__lie, .detail__croise, .detail__lieu')) {
      const r = node.getBoundingClientRect();
      return r.bottom > 0 && r.top < this.D.documentElement.clientHeight && r.right > 0 && r.left < this.D.documentElement.clientWidth;
    }
    return true;
  }

  // ------------------------------------------------------------ calque carte

  /**
   * Une image de la carte, recopiée dans le SVG de chaque image de la vidéo.
   * ``max`` : côté maximal en pixels — les portraits des repères, affichés en
   * vignettes de quelques dizaines de pixels, sont réduits : chaque image de la
   * vidéo pèse alors des centaines de Ko de moins, et la mémoire du téléphone
   * suit.
   */
  async inlineImage(url, max = 0) {
    if (!url || url.startsWith('data:')) return url;
    const hit = this.images.get(url);
    if (hit) {
      // Le plus récemment utilisé passe en fin de file : les plus anciens partent d'abord.
      this.images.delete(url); this.images.set(url, hit);
      return hit.data;
    }
    const entry = { size: 0 };
    // Une image arrivée après le dessin de la carte : la carte est redessinée avec elle.
    const arrived = (data) => { if (data && entry.missed) this.mapDirty = true; return data; };
    entry.data = (async () => {
      try {
        const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 6000);
        const blob = await (await fetch(url, { mode: 'cors', signal: ctrl.signal })).blob();
        let data = max ? await shrink(blob, max) : null;
        if (!data) data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(blob); });
        if (data && this.images.get(url) === entry) { entry.size = data.length; this.imageChars += data.length; this.trimImages(); }
        return data;
        // Un échec reste noté (null) : la même tuile n'est pas redemandée à chaque image.
      } catch { return null; }
    })().then(arrived);
    this.images.set(url, entry);
    return entry.data;
  }

  /** Les fonds de carte déjà vus restent en mémoire, dans une limite de taille (et non de nombre). */
  trimImages() {
    for (const [key, e] of this.images) {
      if (this.imageChars <= this.imageBudget || this.images.size <= 40) break;
      this.images.delete(key); this.imageChars -= e.size;
    }
  }

  styleFor(el, sig, win) {
    let style = this.styleCache.get(sig);
    if (style === undefined) {
      const cs = win.getComputedStyle(el);
      style = PROPS.map((p) => { const v = cs.getPropertyValue(p); return v && v !== 'none' && v !== 'normal' && v !== 'auto' ? `${p}:${v}` : (p === 'display' && v === 'none' ? 'display:none' : (p === 'fill' && v === 'none' ? 'fill:none' : (p === 'stroke' && v === 'none' ? 'stroke:none' : ''))); })
        .filter(Boolean).join(';');
      // Un élément en plein fondu CSS (tuile OpenStreetMap qui apparaît en 240 ms,
      // aplat de pays qui s'efface) : son style du moment n'est pas gardé. Gardé,
      // il servait à toutes les tuiles suivantes — presque transparentes — et le
      // fond détaillé ne se montrait qu'une image de temps en temps (flashs).
      if (el.getAnimations?.().length) return style;
      this.styleCache.set(sig, style);
    }
    return style;
  }

  /** La couleur de la mer de la carte (clair ou sombre, selon le thème du site). */
  seaColor() {
    const win = this.iframe.contentWindow, D = this.D;
    const sheet = D.querySelector('svg.map .sheet');
    const fill = sheet && win.getComputedStyle(sheet).fill;
    if (fill && fill !== 'none' && !fill.startsWith('url')) return fill;
    for (let el = D.querySelector('#map-host'); el; el = el.parentElement) {
      const bg = win.getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
    }
    return '#cddbe4';
  }

  async drawMap() {
    const D = this.D, win = this.iframe.contentWindow;
    const svg = D.querySelector('svg.map'); const host = D.querySelector('#map-host');
    if (!svg || !host) return;
    const r = svg.getBoundingClientRect(); const hr = host.getBoundingClientRect();
    const s = this.scale;
    // Autour du planisphère, la mer : pas de bandes de fond de page dans la vidéo.
    this.ctx.fillStyle = this.seaColor();
    this.ctx.fillRect(hr.left * s, hr.top * s, hr.width * s, hr.height * s);
    const root = `${D.documentElement.dataset.theme || ''}|${host.dataset.mode}|${host.className}|${D.documentElement.dataset.tiles || ''}`;
    // Images de la carte (fonds, portraits) : recopiées en data: d'abord, car un
    // SVG dessiné comme image ne peut rien charger lui-même.
    // Une image lente (fond OpenStreetMap, portrait) ne retient pas l'image de
    // la vidéo plus de 1,2 s : elle est dessinée sans, puis la carte est
    // redessinée dès qu'elle arrive. Les tuiles que la page n'a pas encore
    // affichées ne sont pas demandées.
    const hrefs = new Map();
    const deadline = new Promise((r) => setTimeout(r, 1200, undefined));
    await Promise.all([...svg.querySelectorAll('image')].map(async (el) => {
      const href = el.getAttribute('href') || el.getAttributeNS(XLINK, 'href');
      if (!href) return;
      if (href.startsWith('data:')) { hrefs.set(el, href); return; }
      if (el.classList.contains('tile') && !el.classList.contains('is-loaded')) return;
      const url = new URL(href, D.baseURI).href;
      const data = await Promise.race([this.inlineImage(url, el.classList.contains('tile') ? 0 : 128), deadline]);
      if (data === undefined) { const e = this.images.get(url); if (e) e.missed = true; }
      hrefs.set(el, data || null);
    }));
    // Puis la carte est écrite en texte directement depuis la page, sans copie
    // du DOM (des milliers d'éléments par image, que Safari met longtemps à
    // libérer). Les styles calculés vont dans une feuille partagée, une classe
    // par style distinct, au lieu d'être répétés sur chaque élément.
    const classes = new Map(); const out = [];
    const write = (el, parentSig) => {
      const cls = el.getAttribute('class') || '';
      const sig = `${parentSig}>${el.localName}.${cls}`;
      const style = this.styleFor(el, sig, win);
      if (el !== svg && style.includes('display:none')) return;
      const name = el.localName;
      if (name === 'image' && !hrefs.get(el)) return;
      out.push('<', name);
      if (el === svg) out.push(` xmlns="${SVG_NS}" xmlns:xlink="${XLINK}" width="${r.width}" height="${r.height}"`);
      for (const at of el.attributes) {
        const n = at.name;
        if (n === 'class' || n === 'aria-hidden' || (el === svg && (n === 'width' || n === 'height' || n.startsWith('xmlns')))) continue;
        if (name === 'image' && (n === 'href' || n === 'xlink:href')) continue;
        if (n.startsWith('on')) continue;
        out.push(' ', n, '="', escAttr(at.value), '"');
      }
      if (name === 'image') out.push(' href="', escAttr(hrefs.get(el)), '"');
      if (style) {
        let c = classes.get(style);
        if (!c) { c = `s${classes.size.toString(36)}`; classes.set(style, c); }
        out.push(' class="', c, '"');
      }
      out.push('>');
      if (el === svg) out.push('\u0000');
      for (let child = el.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 1) write(child, sig);
        else if (child.nodeType === 3) out.push(escText(child.nodeValue));
      }
      out.push('</', name, '>');
    };
    write(svg, root);
    const sheet = `<style>${[...classes].map(([st, c]) => `.${c}{${st}}`).join('\n').replace(/</g, '\\3c ')}</style>`;
    const text = out.join('').replace('\u0000', sheet);
    const blob = new Blob([text], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await loadImage(url);
      this.ctx.drawImage(img, r.left * s, r.top * s, r.width * s, r.height * s);
      // L'image décodée (plusieurs Mo) est libérée tout de suite, sans attendre Safari.
      img.removeAttribute('src');
    } finally { URL.revokeObjectURL(url); }
  }

  // --------------------------------------------------------- calque interface

  async drawOverlay() {
    const D = this.D;
    const svg = D.querySelector('svg.map');
    const animating = D.getAnimations?.().some((a) => {
      const target = a.effect?.target; if (target && svg?.contains(target)) return false;
      const p = a.effect?.getComputedTiming().progress; return p != null && p < 1;
    });
    // Le défilement (fiche, panneau) ne laisse aucune trace dans le DOM.
    const scrolls = [...D.querySelectorAll('.fiche__body, .panel__body, .results')].map((e) => Math.round(e.scrollTop)).join(',');
    if (scrolls !== this.scrolls) { this.scrolls = scrolls; this.dirty = true; }
    if (this.dirty || animating || !this.overlay) {
      this.dirty = false;
      // Les fonds placés derrière la carte ne doivent pas la recouvrir.
      const saved = [];
      this.noteMutations(this.observer.takeRecords(), false);
      this.tweaked = new Set();
      for (const sel of TRANSPARENT) for (const el of D.querySelectorAll(sel)) { saved.push([el, el.style.background]); this.tweaked.add(el); el.style.background = 'transparent'; }
      try {
        const t0 = performance.now();
        this.overlay = await domToCanvas(this.context);
        this.overlayMs += performance.now() - t0; this.overlayRenders += 1;
        this.backup('goodOverlay', this.overlay);
      } finally {
        for (const [el, bg] of saved) el.style.background = bg;
        // Ce qui a bougé pendant la photo : la carte le saura ; l'interface, comme avant, non.
        this.noteMutations(this.observer.takeRecords(), false);
        this.tweaked = null;
      }
    }
    this.ctx.drawImage(this.overlay, 0, 0, this.width, this.height);
  }

  // ----------------------------------------------------------------- images

  async renderFrame() {
    try { await this.renderOne(); } catch (e) {
      // Distinguer une panne du rendu d'un plan raté : le metteur en scène la laisse remonter.
      const err = e instanceof Error ? e : new Error(String(e));
      err.renderFailure = true;
      throw err;
    }
  }

  async renderOne() {
    // Reprise : ces images sont déjà sur l'appareil ; le temps avance seulement.
    if (this.frames < this.skip) { this.frames += 1; this.dirty = true; this.mapDirty = true; return; }
    // Plafond atteint : la vidéo est assez longue, on ne filme plus rien.
    if (this.frames >= this.maxFrames) { if (!this.limited) { this.limited = true; this.onLimit?.(); } return; }
    // Une image ratée (page suspendue au mauvais moment) est refaite au retour.
    for (let attempt = 0; ; attempt++) {
      try { await this.drawFrame(); break; } catch (e) {
        if (attempt >= 2) throw e;
        if (document.hidden) await untilVisible();
        this.dirty = true;
      }
    }
    // Une image entièrement noire (Safari a vidé la mémoire de la toile) : refaite,
    // sinon l'image précédente est répétée — jamais de flash noir dans la vidéo.
    for (let k = 0; k < 2 && this.frames > 0 && this.blank(); k++) {
      this.dirty = true; this.mapDirty = true; this.goodMap = null; this.goodOverlay = null;
      this.onWarn?.(`Image ${this.frames} — image noire, nouveau dessin`);
      await this.drawFrame().catch(() => {});
    }
    if (this.frames > 0 && this.lastBlob && this.blank()) {
      this.bytes += this.lastBlob.size; this.batch.push({ i: this.frames, blob: this.lastBlob }); this.frames += 1;
      if (this.batch.length >= 15) await this.flush();
      return;
    }
    // La vignette de la bibliothèque : une image prise vers le premier tiers.
    if (!this.thumb && this.thumbAt >= 0 && this.frames >= this.thumbAt) this.captureThumb();
    // L'iPhone peut refuser une image quand sa mémoire de dessin est pleine :
    // on libère les copies de secours et on réessaie, au lieu de tout recommencer.
    let blob = null;
    for (let k = 0; !blob; k++) {
      try { blob = await toJpeg(this.canvas, this.quality); } catch (e) {
        if (k >= 3) throw e;
        for (const c of [this.goodMap, this.goodOverlay]) if (c) { c.width = 0; c.height = 0; }
        this.goodMap = this.goodOverlay = null; this.mapDirty = true;
        this.images.clear(); this.imageChars = 0;
        this.onWarn?.(`Image ${this.frames} — enregistrement refusé (${e.message}), nouvel essai`);
        await new Promise((r) => setTimeout(r, 300 * (k + 1)));
      }
    }
    this.bytes += blob.size; this.lastBlob = blob;
    this.batch.push({ i: this.frames, blob });
    this.frames += 1;
    if (this.batch.length >= 15) await this.flush();
  }

  /**
   * Une image. Si Safari n'arrive pas à dessiner la carte ou l'interface à
   * cet instant (menu qui s'ouvre, image du site pas encore prête…), la
   * dernière version réussie est réutilisée : une image un peu figée vaut
   * mieux qu'un rendu qui repart de zéro. Seul un échec qui dure (4 s) arrête.
   */
  async drawFrame() {
    const t0 = performance.now();
    // Carte inchangée depuis l'image précédente : on reprend celle-ci telle quelle.
    // Par sécurité, elle est tout de même redessinée toutes les 2 s.
    if (this.goodMap && !this.mapDirty && this.mapAge < this.fps * 2 && !this.mapAnimating()) {
      this.ctx.drawImage(this.goodMap, 0, 0); this.mapAge += 1;
    } else {
      this.ctx.fillStyle = this.seaColor(); this.ctx.fillRect(0, 0, this.width, this.height);
      // Remis à zéro avant le dessin : un changement survenu pendant compte pour l'image suivante.
      this.mapDirty = false; this.mapAge = 0;
      try {
        await this.drawMap();
        this.backup('goodMap', this.canvas);
        this.mapFails = 0; this.mapRenders += 1;
      } catch (e) {
        this.mapDirty = true;
        this.trouble('carte', e, 'mapFails');
        if (this.goodMap) this.ctx.drawImage(this.goodMap, 0, 0);
      }
    }
    this.mapMs += performance.now() - t0;
    try {
      await this.drawOverlay();
      this.overlayFails = 0;
    } catch (e) {
      this.dirty = true;
      this.trouble('interface', e, 'overlayFails');
      if (this.goodOverlay) this.ctx.drawImage(this.goodOverlay, 0, 0, this.width, this.height);
    }
    this.camera();
    this.drawCaption();
    this.drawSubtitle();
    this.drawCursor();
  }

  /** Une animation CSS en cours sur la carte (repère qui pulse, fondu) : elle change sans toucher au DOM. */
  mapAnimating() {
    const svg = this.D.querySelector('svg.map'); if (!svg) return true;
    return !!this.D.getAnimations?.().some((a) => {
      const target = a.effect?.target; if (!target || !svg.contains(target)) return false;
      const p = a.effect?.getComputedTiming().progress; return p != null;
    });
  }

  /** La toile est-elle toute noire (ou vide) ? Vérifié sur une vignette de 8×8. */
  blank() {
    try {
      if (!this.blankProbe) { this.blankProbe = document.createElement('canvas'); this.blankProbe.width = this.blankProbe.height = 8; }
      const g = this.blankProbe.getContext('2d', { willReadFrequently: true });
      g.clearRect(0, 0, 8, 8); g.drawImage(this.canvas, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data; let max = 0;
      for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
      return max < 12;
    } catch { return false; }
  }

  /** Copie de secours d'un calque réussi (une seule toile par calque, réutilisée). */
  backup(name, source) {
    let c = this[name];
    if (!c) { c = this[name] = document.createElement('canvas'); }
    if (c.width !== source.width || c.height !== source.height) { c.width = source.width; c.height = source.height; }
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0);
  }

  trouble(what, e, counter) {
    this[counter] = (this[counter] || 0) + 1;
    const msg = `${what} : ${e?.message || e}`;
    if (msg !== this.lastTrouble) { this.lastTrouble = msg; this.onWarn?.(`Image ${this.frames} — ${msg} (image précédente réutilisée)`); }
    // Pas d'arrêt pour une image ratée : la précédente sert, aussi longtemps qu'il le faut.
    if (this[counter] > this.fps * 60) throw e;
  }

  /**
   * La souris, par-dessus tout : une flèche blanche cerclée de noir, qui
   * « s'enfonce » au clic avec une onde rouge. ``cursorOf()`` donne sa
   * position (pixels de la page du site) et l'heure de l'horloge du studio.
   */
  /**
   * Caméra virtuelle. Le spectateur décroche quand l'image ne bouge plus : dès
   * que la carte et l'interface restent quasi identiques pendant 2 s (lecture
   * d'une fiche, pause), la caméra glisse doucement vers un autre cadrage —
   * tour à tour vers le haut, un plan large, vers le bas — en près de deux
   * secondes, avec une accélération et un freinage progressifs. Elle part
   * toujours du cadrage affiché à l'image d'avant : jamais de saut. (L'ancienne
   * coupe en 0,2 s faisait sauter toute la page d'un bloc : c'était l'à-coup.)
   * Titres, sous-titres et souris sont posés ensuite, jamais coupés.
   */
  camera() {
    const W = this.width, H = this.height, cam = this.cam;
    cam.cur ||= { k: 1, fx: 0.5, fy: 0.5 };
    // Ce qui a changé depuis l'image précédente, sur une vignette de 24×24.
    if (!this.probe) { this.probe = document.createElement('canvas'); this.probe.width = this.probe.height = 24; this.probeCtx = this.probe.getContext('2d', { willReadFrequently: true }); }
    this.probeCtx.drawImage(this.canvas, 0, 0, 24, 24);
    const px = this.probeCtx.getImageData(0, 0, 24, 24).data;
    // On compare au début du plan en cours (et non à l'image d'avant) : une petite
    // animation continue ne compte pas comme un nouveau plan, seul un vrai changement visible.
    let diff = 0;
    if (this.planProbe) for (let i = 0; i < px.length; i += 4) diff += Math.abs(px[i] - this.planProbe[i]) + Math.abs(px[i + 1] - this.planProbe[i + 1]);
    diff /= 24 * 24 * 2;
    if (!this.planProbe || diff > 12) { this.planProbe = new Uint8ClampedArray(px); cam.still = 0; } else cam.still += 1;
    const glisse = Math.round(this.fps * 1.8);
    // Trop longtemps sur le même plan, et la caméra posée : elle repart vers un autre cadrage.
    if (cam.still >= this.maxStill && !cam.from) {
      const wide = W > H;
      const SHOTS = wide
        ? [{ k: 1.14, fx: 0.5, fy: 0.44 }, { k: 1.02, fx: 0.5, fy: 0.5 }, { k: 1.18, fx: 0.58, fy: 0.54 }, { k: 1.08, fx: 0.42, fy: 0.5 }]
        : [{ k: 1.14, fx: 0.5, fy: 0.4 }, { k: 1.02, fx: 0.5, fy: 0.5 }, { k: 1.18, fx: 0.5, fy: 0.62 }, { k: 1.08, fx: 0.5, fy: 0.5 }];
      const next = SHOTS[cam.cut % SHOTS.length];
      cam.from = { ...cam.cur }; cam.to = next; cam.at = this.frames;
      cam.cut += 1; cam.cuts += 1; cam.still = 0;
      this.planProbe = null; // le nouveau cadrage ouvre un nouveau plan
    }
    let { k, fx, fy } = cam.cur;
    if (cam.from) {
      // Accélération puis freinage, sur près de deux secondes.
      const t = Math.min(1, (this.frames - cam.at) / glisse);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      k = cam.from.k + (cam.to.k - cam.from.k) * e;
      fx = cam.from.fx + (cam.to.fx - cam.from.fx) * e;
      fy = cam.from.fy + (cam.to.fy - cam.from.fy) * e;
      if (t >= 1) { cam.from = null; cam.base = { ...cam.to }; cam.posee = this.frames; }
    } else if (cam.base) {
      // Posée, la caméra continue d'avancer très lentement (+3 % en 4 s) : l'image
      // n'est jamais parfaitement immobile, et le mouvement ne s'arrête jamais net.
      const p = Math.min(1, (this.frames - cam.posee) / (this.fps * 4));
      k = cam.base.k * (1 + 0.03 * (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2));
    }
    cam.cur = { k, fx, fy };
    this.view = null;
    if (k <= 1.001) return;
    const sw = W / k, sh = H / k;
    const sx = Math.min(W - sw, Math.max(0, fx * W - sw / 2)), sy = Math.min(H - sh, Math.max(0, fy * H - sh / 2));
    if (!this.camCanvas) { this.camCanvas = document.createElement('canvas'); this.camCanvas.width = W; this.camCanvas.height = H; }
    const g = this.camCanvas.getContext('2d');
    g.drawImage(this.canvas, 0, 0);
    this.ctx.drawImage(this.camCanvas, sx, sy, sw, sh, 0, 0, W, H);
    this.view = { k, sx, sy };
  }

  drawCursor() {
    const c = this.cursorOf?.(); if (!c?.visible) return;
    const ctx = this.ctx, s = this.scale;
    // La souris suit le cadrage de la caméra virtuelle.
    const v = this.view;
    const x = v ? (c.x * s - v.sx) * v.k : c.x * s, y = v ? (c.y * s - v.sy) * v.k : c.y * s;
    const age = c.now - c.pressAt;
    const fade = Math.min(1, Math.max(0, (c.now - c.shownAt) / 250));
    ctx.save();
    ctx.globalAlpha = fade;
    if (age >= 0 && age < 450) {
      const k = age / 450;
      ctx.beginPath(); ctx.arc(x, y, (6 + 24 * k) * s, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(179, 38, 58, ${0.35 * (1 - k)})`; ctx.fill();
      ctx.lineWidth = 2.5 * s; ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`; ctx.stroke();
    }
    if (c.down) { ctx.beginPath(); ctx.arc(x, y, 9 * s, 0, Math.PI * 2); ctx.fillStyle = 'rgba(179, 38, 58, 0.3)'; ctx.fill(); }
    const u = 1.45 * s * (age >= 0 && age < 160 ? 0.86 : c.down ? 0.92 : 1);
    ctx.translate(x, y); ctx.scale(u, u);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, 17); ctx.lineTo(4.4, 13.2); ctx.lineTo(7.4, 20); ctx.lineTo(10.2, 18.8);
    ctx.lineTo(7.3, 12.2); ctx.lineTo(12.8, 12.2); ctx.closePath();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.3; ctx.strokeStyle = '#111'; ctx.stroke();
    ctx.restore();
  }

  /**
   * Titre à l'écran de la scène en cours (nom, dates, lieu…), posé par le
   * réalisateur. Son fondu se compte en images : une reprise après coupure
   * redessine exactement les mêmes.
   */
  setCaption(caption, seconds) {
    this.cap = caption?.title ? { ...caption, from: this.frames, to: this.frames + Math.round(seconds * this.fps) } : null;
  }

  drawCaption() {
    const c = this.cap; if (!c) return;
    const fade = Math.round(this.fps * 0.4);
    // Le texte d'accroche est là dès la première image (pas de fondu d'entrée).
    const a = Math.min(1, c.instant ? 1 : (this.frames - c.from + 1) / fade, (c.to - this.frames) / fade);
    if (a <= 0) return;
    const ctx = this.ctx, W = this.width, H = this.height, u = Math.min(W, H) / 1080, wide = W > H;
    const pad = 26 * u, maxW = W * (wide ? 0.5 : 0.84);
    const wrap = (text, font, max, lines) => {
      ctx.font = font; const out = []; let line = '';
      for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > max && line) { out.push(line); line = word; } else line = next;
        if (out.length === lines) break;
      }
      if (line && out.length < lines) out.push(line);
      else if (out.length === lines && line) out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, '…');
      return out;
    };
    const tFont = `600 ${Math.round(48 * u)}px Georgia, "Times New Roman", serif`, sFont = `400 ${Math.round(28 * u)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const title = wrap(c.title, tFont, maxW - 2 * pad, 2), sub = wrap(c.sub, sFont, maxW - 2 * pad, 3);
    const tH = 56 * u, sH = 36 * u;
    const boxH = pad * 2 + title.length * tH + (sub.length ? 8 * u + sub.length * sH : 0);
    ctx.font = tFont; let wMax = Math.max(...title.map((l) => ctx.measureText(l).width));
    ctx.font = sFont; if (sub.length) wMax = Math.max(wMax, ...sub.map((l) => ctx.measureText(l).width));
    const boxW = Math.min(maxW, wMax + 2 * pad + 10 * u);
    const x = wide ? W * 0.04 : (W - boxW) / 2, y = c.top ? H * (wide ? 0.11 : 0.08) : H - boxH - H * (wide ? 0.07 : 0.1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(24, 18, 12, 0.74)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, boxW, boxH, 18 * u) : ctx.rect(x, y, boxW, boxH); ctx.fill();
    ctx.fillStyle = '#b3263a'; ctx.fillRect(x, y + 14 * u, 6 * u, boxH - 28 * u);
    ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
    ctx.font = tFont; title.forEach((l, i) => ctx.fillText(l, x + pad + 10 * u, y + pad + i * tH));
    ctx.font = sFont; ctx.fillStyle = 'rgba(255, 246, 232, 0.9)';
    sub.forEach((l, i) => ctx.fillText(l, x + pad + 10 * u, y + pad + title.length * tH + 8 * u + i * sH));
    ctx.restore();
  }

  /**
   * Sous-titres de la voix off, pour ceux qui regardent sans le son : la phrase
   * de la scène, découpée en morceaux de quelques mots, chacun affiché le temps
   * qu'il est dit (au prorata de ses mots sur la durée de la phrase lue).
   */
  setSubtitle(text, seconds) {
    const w = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length || !seconds) { this.sub = null; return; }
    const chunks = []; let cur = [];
    for (const word of w) {
      cur.push(word);
      // Un morceau s'arrête à la ponctuation forte, ou vers 6 mots — jamais sur un petit mot
      // (« son », « le », « de »…) qui annonce la suite.
      const small = /^(le|la|les|l'|un|une|des|du|de|d'|son|sa|ses|ce|cette|à|au|aux|et|en|par|pour|qui|que|il|elle|ne|se|sur|dans)$/i.test(word);
      if (/[.!?…:;]$/.test(word) || (cur.length >= 6 && !small) || cur.length >= 8 || (cur.length >= 4 && /,$/.test(word))) { chunks.push(cur); cur = []; }
    }
    if (cur.length) chunks.push(cur);
    const per = seconds * this.fps / w.length;
    let at = this.frames;
    this.sub = chunks.map((c) => { const from = at; at += Math.max(1, Math.round(c.length * per)); return { text: c.join(' '), from, to: at }; });
    (this.subLog ||= []).push(...this.sub);
  }

  drawSubtitle() {
    // Le sous-titre ne disparaît jamais en cours de vidéo : entre deux phrases, le
    // dernier morceau reste à l'écran jusqu'au suivant (le spectateur garde un texte à lire).
    let c = this.sub?.find((x) => this.frames >= x.from && this.frames < x.to);
    if (!c && this.sub?.length && this.frames >= this.sub.at(-1).to) c = this.sub.at(-1);
    if (!c) return;
    const ctx = this.ctx, W = this.width, H = this.height, u = Math.min(W, H) / 1080, wide = W > H;
    const size = Math.round((wide ? 46 : 58) * u);
    ctx.save();
    ctx.font = `800 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Deux lignes au plus, au centre (hors des bords où l'application place ses boutons).
    const maxW = W * (wide ? 0.7 : 0.82), lines = []; let line = '';
    for (const word of c.text.split(' ')) { const next = line ? `${line} ${word}` : word; if (ctx.measureText(next).width > maxW && line) { lines.push(line); line = word; } else line = next; }
    if (line) lines.push(line);
    const lh = size * 1.22, y0 = H * (wide ? 0.84 : 0.7) - ((lines.length - 1) * lh) / 2;
    const bw = Math.min(W * 0.92, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.1), bh = lines.length * lh + size * 0.5;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(W / 2 - bw / 2, y0 - lh / 2 - size * 0.25, bw, bh, 14 * u) : ctx.rect(W / 2 - bw / 2, y0 - lh / 2 - size * 0.25, bw, bh); ctx.fill();
    ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.14; ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'; ctx.fillStyle = '#fff';
    lines.forEach((l, i) => { ctx.strokeText(l, W / 2, y0 + i * lh); ctx.fillText(l, W / 2, y0 + i * lh); });
    ctx.restore();
  }

  /** Range les dernières images (et la vignette) : au pire 15 images perdues si la page est fermée. */
  async flush() {
    if (!this.batch.length) return;
    const batch = this.batch; this.batch = [];
    const thumb = this.thumb && !this.thumbStored ? await this.thumb : null;
    if (thumb) this.thumbStored = true;
    await this.store(batch, thumb, this.frames);
  }

  captureThumb() {
    const w = 360, h = Math.round(360 * this.height / this.width);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(this.canvas, 0, 0, w, h);
    this.thumb = new Promise((r) => c.toBlob((b) => r(b), 'image/jpeg', 0.8));
  }

  async finish() {
    await this.flush();
    this.observer.disconnect();
    destroyContext(this.context);
    this.release();
    const drawn = Math.max(1, this.frames - this.skip);
    // Les sous-titres tels qu'affichés (chacun jusqu'au suivant), en secondes : pour le fichier .srt.
    const log = (this.subLog || []).slice().sort((a, b) => a.from - b.from);
    const subs = log.map((x, i) => ({ text: x.text, from: x.from / this.fps, to: (log[i + 1]?.from ?? this.frames) / this.fps }));
    return { frames: this.frames, subs, thumb: this.thumb ? await this.thumb : null, bytes: this.bytes,
      stats: { mapMs: this.mapMs / drawn, mapRenders: this.mapRenders, cuts: this.cam.cuts, limited: !!this.limited, overlayMs: this.overlayMs / Math.max(1, this.overlayRenders), overlayRenders: this.overlayRenders } };
  }

  abort() { this.observer?.disconnect(); try { destroyContext(this.context); } catch { /* jamais créé */ } this.release(); }

  /** Rend la mémoire des toiles tout de suite (Safari les garde sinon longtemps). */
  release() {
    for (const c of [this.canvas, this.overlayCanvas, this.goodMap, this.goodOverlay, this.camCanvas]) if (c) { c.width = 0; c.height = 0; }
    this.images.clear(); this.imageChars = 0; this.styleCache.clear(); this.overlay = null;
  }
}

/**
 * Assemble le MP4 d'un rendu à partir des images rangées sur l'appareil.
 * ``onProgress(i, n)`` suit l'avancement. Lève une erreur si l'encodeur est
 * perdu (iOS le reprend parfois aux pages en arrière-plan) : il suffit de
 * relancer, les images ne bougent pas.
 */
export async function encodeJob(library, job, onProgress = () => {}) {
  const { width, height, fps } = job; const n = job.frames;
  // Vidéo filmée plus longue que la durée demandée : une image sur k est
  // gardée (accéléré régulier), pour durer exactement ce qui a été demandé.
  // Avec une voix off IA, jamais d'accéléré : la voix donne le rythme.
  const clips = (job.voiceClips || []).filter((c) => c.blob);
  let out = job.target && !clips.length ? Math.max(1, Math.min(n, Math.round(job.target * fps))) : n;
  const picked = await pickCodec(width, height, fps);
  if (!picked) throw new Error("ce navigateur ne sait pas encoder de vidéo");
  // Le son (musique composée, voix off) : calculé à la durée exacte des images.
  let sound = null, aconf = null, soundNote = '';
  if (job.music || job.voice || clips.length) {
    aconf = await audioConfig();
    if (!aconf) soundNote = 'ce navigateur ne sait pas encoder le son : vidéo muette';
    else {
      try {
        let placed = null;
        if (clips.length) {
          // Chaque phrase au moment où sa scène commence dans la vidéo.
          placed = await placeClips(clips.map((c) => ({ blob: c.blob, start: (job.shotStarts?.[c.id] ?? 0) / fps })), aconf.sampleRate);
          // La voix finit après la dernière image : celle-ci reste à l'écran jusqu'à la fin de la phrase.
          out = Math.max(out, Math.ceil((placed.end + 0.6) * fps));
        }
        sound = await soundtrack(out / fps, { music: !!job.music, voiceBlob: clips.length ? null : job.voice || null, voice: placed?.voice || null, sampleRate: aconf.sampleRate });
      } catch (e) { soundNote = `son non calculé (${e.message}) : vidéo muette`; sound = null; }
    }
  }
  // Accéléré : TOUTES les images sont gardées, chacune un peu plus brève
  // (ex. ×1,15 : 34,5 images/s). Sauter une image sur 7 faisait des à-coups
  // visibles dans les mouvements de la carte. Voix plus longue que les images :
  // la dernière image est répétée.
  const fast = out < n;
  const count = fast ? n : out;
  const source = (k) => Math.min(n - 1, k);
  const step = 1e6 / fps * (fast ? out / n : 1); // durée d'une image, en µs
  // En accéléré, les instants des images ne tombent plus sur des 1/30 s : échelle de temps fine.
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: picked.mux, width, height, ...(fast ? {} : { frameRate: fps }) },
    ...(sound ? { audio: { codec: aconf.mux, numberOfChannels: 2, sampleRate: aconf.sampleRate } } : {}),
    fastStart: 'in-memory' });
  let failure = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
  encoder.configure(picked.config);
  let last = null;
  try {
    let from = -1, blobs = [], shown = -1;
    for (let i = 0; i < count; i++) {
      if (failure) throw failure;
      const src = source(i);
      if (src >= from + blobs.length || src < from) { from = src; blobs = await library.frames(job.id, from, Math.min(n, from + 30)); }
      // Une image manquante (page fermée entre deux rangements) : on répète la précédente.
      if (src !== shown && blobs[src - from]) { last?.close(); last = await createImageBitmap(blobs[src - from]); shown = src; }
      if (!last) continue;
      const frame = new VideoFrame(last, { timestamp: Math.round(i * step), duration: Math.round(step) });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4 && !failure) {
        await new Promise((r) => { encoder.addEventListener?.('dequeue', r, { once: true }); setTimeout(r, 50); });
      }
      if (i % 15 === 0) onProgress(i, count);
    }
    await encoder.flush();
    if (failure) throw failure;
    if (sound) {
      try { await encodeAudio(muxer, sound, aconf); } catch (e) { soundNote = `son non encodé (${e.message})`; }
    }
    muxer.finalize();
  } finally {
    last?.close();
    try { encoder.close(); } catch { /* déjà fermé */ }
  }
  onProgress(count, count);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4', type: 'video/mp4', seconds: out / fps, codec: picked.mux,
    sound: sound ? [job.music && 'musique', clips.length ? 'voix off IA' : job.voice && 'voix off'].filter(Boolean).join(' + ') : '', soundNote };
}
