import { Clock, DRY, SanctiMaps, SiteData, fold } from './sanctimaps.js';
import { KeepAlive } from './keepalive.js';
import { Library, fileName } from './library.js';
import { Planner, STYLES, parseCentury, total } from './planner.js';
import { Director } from './director.js';
import { StageRecorder, canRecord } from './recorder.js';
import { FrameRenderer, canRender, encodeJob } from './render.js';
import { EMOJI, Realisateur, VARIANTS, renumber as renumberScenes } from './realisateur.js';
import { parseVoiceId, saveVoiceSettings, speak, speakScenario, voiceReady, voiceSettings } from './voix.js';
import { speechSeconds } from './narrateur.js';
import { disableNotifications, enableNotifications, notify, notifyState, registerWorker, wanted as notifyWanted } from './notify.js';

const params = new URLSearchParams(location.search);
const SRC = params.get('src') || 'https://sanctimaps.fr/';
const LOGICAL = { '16:9': [1600, 900], '9:16': [900, 1600], '1:1': [1000, 1000] };
const OUTPUT = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] };
const $ = (s) => document.querySelector(s);

const ui = {
  request: $('#request'), aspect: $('#aspect'), style: $('#style'), plan: $('#plan'), shoot: $('#shoot'), play: $('#play'),
  stop: $('#stop'), timeline: $('#timeline'), notes: $('#notes'), log: $('#log'), wrap: $('#stage-wrap'), stage: $('#stage'),
  overlay: $('#overlay'), state: $('#state'), memory: $('#memory'), result: $('#result'), cmd: $('#cmd'), cmdGo: $('#cmd-go'),
  recHint: $('#rec-hint'), total: $('#total'), capture: $('#capture'), progress: $('#progress'),
  progressFill: $('#progress-fill'), progressPause: $('#progress-pause'), progressText: $('#progress-text'), cmdResult: $('#cmd-result'),
  toast: $('#toast'), resume: $('#resume'), resumeText: $('#resume-text'), resumeLog: $('#resume-log'), resumeGo: $('#resume-go'), resumeDrop: $('#resume-drop'),
  auto: $('#auto'), steps: $('#steps'), versions: $('#versions'), reasoning: $('#reasoning'), checks: $('#checks'), captions: $('#captions'), cursor: $('#cursor'),
  board: $('#board'), edit: $('#edit'), improve: $('#improve'), addScene: $('#add-scene'), caption: $('#caption'), tasks: $('#tasks'), taskList: $('#task-list'),
  addPause: $('#add-pause'), clear: $('#clear'), library: $('#library'), libList: $('#library-list'), libUsage: $('#library-usage'),
  demo: $('#demo'), demoList: $('#demo-list'), demoAll: $('#demo-all'), demoEmpty: $('#demo-empty'),
  music: $('#music'), voice: $('#voice'), voiceState: $('#voice-state'),
  aiVoice: $('#ai-voice'), elVoice: $('#el-voice'), elKey: $('#el-key'), elTest: $('#el-test'), elState: $('#el-state'), elBadge: $('#el-badge'),
  voiceSetup: $('#voice-setup'), listen: $('#listen'), subtitles: $('#subtitles'),
};

// ------------------------------------------------------- voix off IA

// Les accroches et fins des dernières vidéos : la suivante en prend d'autres.
const RECENT = 'sanctimaps-studio.voix-recentes';
function recentLines() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
function rememberLines(ids) {
  if (!ids?.length) return;
  try { localStorage.setItem(RECENT, JSON.stringify([...ids, ...recentLines()].slice(0, 12))); } catch { /* sans stockage */ }
}
function refreshVoiceSetup() {
  const s = voiceSettings();
  ui.elVoice.value = s.voiceId || ''; ui.elKey.value = s.apiKey || '';
  ui.aiVoice.checked = s.enabled !== false;
  ui.elBadge.textContent = voiceReady(s) ? '— prête' : '— à régler';
  if (!voiceReady(s) && s.enabled !== false) ui.voiceSetup.open = true;
}
function storeVoiceSetup() {
  const s = voiceSettings();
  const id = parseVoiceId(ui.elVoice.value);
  if (ui.elVoice.value.trim() && !id) ui.elState.textContent = '⚠️ ID de voix non reconnu : collez l\'ID (ou le lien) copié depuis ElevenLabs.';
  saveVoiceSettings({ ...s, voiceId: id || '', apiKey: ui.elKey.value.trim(), enabled: ui.aiVoice.checked });
  if (id && ui.elVoice.value.trim() !== id) ui.elVoice.value = id;
  ui.elBadge.textContent = voiceReady() ? '— prête' : '— à régler';
}
for (const el of [ui.elVoice, ui.elKey]) el.addEventListener('change', storeVoiceSetup);
ui.aiVoice.addEventListener('change', () => { storeVoiceSetup(); if (ui.aiVoice.checked && !voiceReady()) ui.voiceSetup.open = true; });
let voicePlayer = null;
function playBlobs(blobs) {
  voicePlayer?.pause();
  const audio = voicePlayer = new Audio();
  let i = 0;
  const next = () => { if (i >= blobs.length || voicePlayer !== audio) return; const url = URL.createObjectURL(blobs[i++]); audio.src = url; audio.play().catch(() => {}); };
  audio.addEventListener('ended', () => setTimeout(next, 150));
  next();
}
ui.elTest.addEventListener('click', async () => {
  storeVoiceSetup();
  if (!voiceReady()) { ui.elState.textContent = '⚠️ Collez d\'abord l\'ID de la voix et la clé API.'; return; }
  ui.elTest.disabled = true; ui.elState.textContent = 'Lecture en cours…';
  try {
    const { blob, seconds } = await speak('Il y a des histoires que la carte garde en mémoire. Voici celle des saints, sur SanctiMaps.');
    playBlobs([blob]);
    ui.elState.textContent = `✅ Voix prête (${seconds.toFixed(1)} s). Elle lira la voix off de chaque vidéo.`;
  } catch (e) { ui.elState.textContent = `⚠️ ${e.message}`; }
  finally { ui.elTest.disabled = false; }
});
ui.listen.addEventListener('click', async () => {
  if (!scenario?.shots?.some((s) => s.narration)) { log('Ce storyboard n\'a pas de voix off.'); return; }
  if (!voiceReady()) { ui.voiceSetup.open = true; ui.voiceSetup.scrollIntoView({ block: 'center' }); log('Voix off IA : réglez d\'abord l\'ID de la voix et la clé API ElevenLabs.'); return; }
  ui.listen.disabled = true; const label = ui.listen.textContent;
  try {
    const clips = await speakScenario(scenario, { onProgress: (i, n) => { ui.listen.textContent = `🔊 Préparation ${i}/${n}…`; } });
    playBlobs(clips.map((c) => c.blob));
    log(`Voix off : ${clips.length} phrases, ${clips.reduce((a, c) => a + c.seconds, 0).toFixed(0)} s de voix.`);
  } catch (e) { log(`Voix off IA : ${e.message}.`); }
  finally { ui.listen.disabled = false; ui.listen.textContent = label; }
});

/**
 * Avant le tournage : la voix off de chaque scène est lue par ElevenLabs, puis
 * chaque scène reçoit le temps de dire sa phrase. Les phrases sont gardées avec
 * la vidéo en cours (une reprise ne les redemande pas). Sans réglage ou en cas
 * d'erreur, la vidéo se fait sans voix off IA, et le journal dit pourquoi.
 */
async function prepareVoice(job, scn) {
  if (!job.aiVoice || job.voiceClips?.length) return;
  if (!scn.shots.some((s) => s.narration)) return;
  if (!voiceReady()) { log('Voix off IA non réglée (ID de la voix et clé API ElevenLabs) : vidéo sans voix off.'); job.aiVoice = false; return; }
  setProgress(job, 'voice');
  keepAlive.update('voix off', true);
  log(`Voix off IA : lecture de ${scn.shots.filter((s) => s.narration).length} phrases par ElevenLabs…`);
  let clips;
  try { clips = await speakScenario(scn, { onProgress: (i, n) => { if (n) setProgress(job, 'voice', (i / n) * 100); } }); }
  catch (e) { log(`Voix off IA impossible (${e.message}) : la vidéo se fait sans voix off.`); job.aiVoice = false; return; }
  // Chaque phrase a le temps d'être dite avant la suivante : les scènes qui parlent s'allongent au besoin.
  const at = new Map(scn.shots.map((s, i) => [s.id, i]));
  let added = 0;
  clips.forEach((c, k) => {
    const i = at.get(c.id); const end = k + 1 < clips.length ? at.get(clips[k + 1].id) : scn.shots.length;
    const span = scn.shots.slice(i, end).reduce((a, s) => a + s.duration, 0);
    const need = c.seconds + 0.35;
    if (need > span) { const d = need - span; scn.shots[end - 1].duration = +(scn.shots[end - 1].duration + d).toFixed(2); added += d; }
  });
  job.voiceClips = clips.map((c) => ({ id: c.id, blob: c.blob, seconds: c.seconds }));
  const said = clips.reduce((a, c) => a + c.seconds, 0);
  log(`Voix off IA prête : ${said.toFixed(1)} s de voix${added > 0.2 ? ` ; scènes allongées de ${added.toFixed(1)} s pour qu'elle ait le temps de tout dire` : ''}.`);
  await library.saveJob(job);
}
// L'instant où commence chaque scène pendant le tournage (en images) : la voix s'y cale.
let shotStarts = null;
// Les phrases lues (durée par scène) : les sous-titres s'affichent pendant qu'elles sont dites.
let subtitleClips = null;

const clock = new Clock();
const keepAlive = new KeepAlive();
// Garder la musique du téléphone (par défaut) ou prendre la main pour le rendu en arrière-plan le plus sûr.
const MUSIC = 'sanctimaps-studio.musique';
try { $('#keep-music').checked = localStorage.getItem(MUSIC) !== 'non'; } catch { /* sans stockage */ }
keepAlive.mix = $('#keep-music').checked;
$('#keep-music').addEventListener('change', (e) => {
  keepAlive.mix = e.target.checked;
  try { localStorage.setItem(MUSIC, e.target.checked ? 'oui' : 'non'); } catch { /* sans stockage */ }
});
const library = new Library();
// La voix off enregistrée pour le storyboard en cours : { blob, seconds, signature }.
let voiceTake = null;
const data = new SiteData(SRC);
const dataReady = data.load();
dataReady.catch(() => {});
let sm = null, director = null, scenario = null, busy = false, iframe = null, activeRenderer = null;
// ``busy`` : la carte sert à une action en direct (aperçu, pilotage).
// ``rendering`` : une vidéo se fabrique en arrière-plan ; le reste du studio
// (réalisateur, storyboard, bibliothèque) reste utilisable.
let rendering = false, generating = false, stageAspect = null, playingScn = null, directed = null;

// Le journal est aussi gardé sur l'appareil : si le téléphone ferme la page
// pendant un rendu, on retrouve au retour ce qui s'est passé juste avant.
const JOURNAL = 'sanctimaps-studio.journal';
const previousJournal = (() => { try { return JSON.parse(localStorage.getItem(JOURNAL) || '[]'); } catch { return []; } })();
let journal = [];
function log(line) {
  ui.log.textContent += line + '\n'; ui.log.scrollTop = ui.log.scrollHeight;
  const d = new Date();
  journal.push(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${line}`);
  if (journal.length > 120) journal = journal.slice(-120);
  try { localStorage.setItem(JOURNAL, JSON.stringify(journal)); } catch { /* sans stockage */ }
}
function overlay(html) { ui.overlay.innerHTML = html || ''; ui.overlay.classList.toggle('on', !!html); }
function setBusy(b) { busy = b; refresh(); }
/** L'état des boutons : seul ce qui a besoin de la carte attend la fin d'un rendu. */
function refresh() {
  const stageBusy = busy || rendering;
  ui.plan.disabled = ui.auto.disabled = generating;
  ui.improve.disabled = generating || !scenario?.shots?.length;
  ui.shoot.disabled = generating || (busy && !rendering);
  for (const el of [ui.play, ui.cmdGo, ui.capture, ui.demo]) el.disabled = stageBusy;
  ui.stop.disabled = !busy || rendering;
  ui.play.title = rendering ? 'La carte est occupée par la vidéo en cours de fabrication.' : '';
}

// ---------------------------------------------------------------- scène

function layout() {
  const [lw, lh] = LOGICAL[stageAspect || ui.aspect.value];
  const shooting = document.body.classList.contains('shooting');
  const availW = shooting ? innerWidth : ui.wrap.parentElement.clientWidth;
  const availH = shooting ? innerHeight : Math.max(260, Math.min(innerHeight * 0.72, availW * lh / lw));
  const scale = Math.min(availW / lw, availH / lh);
  ui.stage.style.width = `${lw}px`; ui.stage.style.height = `${lh}px`;
  ui.stage.style.transform = `translate(${(availW - lw * scale) / 2}px, ${shooting ? (availH - lh * scale) / 2 : 0}px) scale(${scale})`;
  ui.wrap.style.height = `${shooting ? availH : lh * scale}px`;
}
addEventListener('resize', layout);

async function loadStage(aspect = ui.aspect.value, styleName = ui.style.value) {
  if (demo.on) toggleDemo(false);
  stageAspect = aspect;
  overlay('Chargement de SanctiMaps…');
  // L'ancienne carte est vidée avant d'être retirée : sur iPhone, sa mémoire
  // (des centaines de Mo) est rendue tout de suite au lieu de s'accumuler.
  if (iframe) { try { iframe.src = 'about:blank'; } catch { /* déjà parti */ } }
  ui.stage.replaceChildren();
  iframe = document.createElement('iframe');
  iframe.title = 'SanctiMaps';
  iframe.src = `studio/frame.html?vt=1&src=${encodeURIComponent(SRC)}`;
  ui.stage.append(iframe);
  // La souris de l'aperçu (dans la vidéo, le rendu la dessine lui-même).
  const pointer = document.createElement('div'); pointer.className = 'cursor'; pointer.hidden = true;
  pointer.innerHTML = '<svg viewBox="-1 -1 15 23" width="19" height="29" aria-hidden="true"><path d="M0 0L0 17L4.4 13.2L7.4 20L10.2 18.8L7.3 12.2L12.8 12.2Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg><span></span>';
  ui.stage.append(pointer);
  layout();
  await new Promise((r) => iframe.addEventListener('load', r, { once: true }));
  // Le studio tient l'horloge des animations dès le chargement (voir frame.html).
  clock.attach(iframe.contentWindow);
  sm = new SanctiMaps(iframe, clock, STYLES[styleName] || STYLES.documentary, log);
  sm.onCursor = (c, event) => {
    if (rendering) return;
    pointer.hidden = !c.visible; pointer.classList.toggle('down', c.down);
    pointer.style.transform = `translate(${c.x}px, ${c.y}px)`;
    if (event === 'press') { pointer.classList.remove('press'); void pointer.offsetWidth; pointer.classList.add('press'); }
  };
  // La page du cadre est remplacée par celle du site : on attend qu'elle soit là.
  await sm.waitFor('page SanctiMaps', () => iframe.contentDocument?.querySelector('#map-host'), 60000);
  await sm.open(data);
  // La préparation de la carte ne compte pas : la souris n'apparaît qu'au premier geste de la vidéo.
  sm.cursor.visible = false; sm.onCursor?.(sm.cursor);
  director = new Director(sm, data, {
    onShot: (shot, rehearsal) => {
      if (!rehearsal && shotStarts && activeRenderer) shotStarts[shot.id] = activeRenderer.frames;
      if (!rehearsal && subtitleClips && activeRenderer && subtitleClips.has(shot.id)) activeRenderer.setSubtitle(shot.narration, subtitleClips.get(shot.id));
      if (rendering) stopCheck(null, true);
      if (playingScn === scenario) markShot(shot.id, rehearsal ? 'répétition' : 'en cours');
      if (!rehearsal) showCaption(shot);
    },
    onReport: (shot, rep, rehearsal) => { if (playingScn === scenario) markShot(shot.id, null, rep); log(`${rehearsal ? '[répétition] ' : ''}${shot.id} ${rep}`); },
  });
  overlay('');
}

window.addEventListener('message', (e) => {
  if (e.data?.type === 'sm-frame-error') overlay(`Impossible de charger SanctiMaps (${e.data.message}).<br>Vérifiez la connexion puis rechargez la page.`);
});

// ------------------------------------------------------------- scénario

const STORE = 'sanctimaps-studio.v1';
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ scenario, request: ui.request.value, aspect: ui.aspect.value, style: ui.style.value })); } catch { /* stockage indisponible */ }
}
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!saved) return;
    if (saved.request && !params.get('demande')) ui.request.value = saved.request;
    if (saved.aspect && LOGICAL[saved.aspect] && !params.get('format')) ui.aspect.value = saved.aspect;
    if (saved.style && STYLES[saved.style]) ui.style.value = saved.style;
    if (saved.scenario?.shots?.length) scenario = saved.scenario;
  } catch { /* données illisibles : on repart de zéro */ }
}

/**
 * Le storyboard : chaque scène avec sa fonction, son action, son titre à
 * l'écran et sa durée. « ✏️ Modifier » ouvre l'édition : durée, ordre,
 * remplacement de l'action, suppression.
 */
function renderTimeline() {
  if (voiceTake) refreshVoiceState();
  ui.timeline.replaceChildren();
  if (!scenario) { ui.total.textContent = ''; ui.notes.textContent = ''; save(); refresh(); return; }
  let t = 0;
  scenario.shots.forEach((s, i) => {
    const li = document.createElement('li'); li.dataset.id = s.id;
    li.innerHTML = `<span class="t">${t.toFixed(1)} s</span>
      <span class="scene-head"></span>
      <span class="lbl"></span>
      <span class="st"></span>
      <span class="scene-cap"></span>
      <span class="edit">
        <label class="dur"><input type="number" min="0.5" max="60" step="0.5" inputmode="decimal" aria-label="Durée en secondes"> s</label>
        <button class="mini" data-do="change" aria-label="Changer l'action">✎</button>
        <button class="mini" data-do="up" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="mini" data-do="down" aria-label="Descendre" ${i === scenario.shots.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="mini del" data-do="del" aria-label="Supprimer">✕</button>
      </span>`;
    li.querySelector('.scene-head').textContent = `SCÈNE ${i + 1} — ${s.duration.toFixed(1).replace('.0', '')} s${s.purpose ? ' · ' + s.purpose : ''}`;
    li.querySelector('.lbl').textContent = `${EMOJI[s.action] || '•'} ${s.label}`;
    const capEl = li.querySelector('.scene-cap');
    if (s.caption?.title && (scenario.captions !== false || s.caption.force)) capEl.textContent = `« ${s.caption.title}${s.caption.sub ? ' — ' + s.caption.sub : ''} »`; else capEl.remove();
    // La voix off de la scène, lisible et modifiable : « elle fait ce qu'on lui dit ».
    if (s.narration || ui.board.classList.contains('editing')) {
      const v = document.createElement('span'); v.className = 'scene-voice';
      v.textContent = s.narration ? `🎙️ « ${s.narration} »` : '🎙️ (pas de voix)';
      const b = document.createElement('button'); b.className = 'mini'; b.textContent = '✎'; b.setAttribute('aria-label', 'Modifier la voix off de cette scène');
      b.addEventListener('click', () => {
        const t = prompt('Texte de la voix off pour cette scène (vide : pas de voix) :', s.narration || '');
        if (t === null) return;
        s.narration = t.trim().replace(/\s+/g, ' ');
        // Une phrase plus longue que la scène : la scène s'allonge.
        const need = speechSeconds(s.narration) + 0.3;
        if (s.narration && need > s.duration) s.duration = +need.toFixed(1);
        renderTimeline();
      });
      v.append(b); li.append(v);
    }
    const input = li.querySelector('input'); input.value = s.duration;
    input.addEventListener('change', () => {
      const v = parseFloat(String(input.value).replace(',', '.'));
      if (Number.isFinite(v) && v >= 0.5 && v <= 60) s.duration = +v.toFixed(2);
      // Redessiner après la fin de l'événement : le champ est encore en cours d'édition.
      setTimeout(renderTimeline);
    });
    li.querySelector('.edit').addEventListener('click', async (e) => {
      const what = e.target.closest('button')?.dataset.do; if (!what) return;
      const list = scenario.shots;
      if (what === 'del') list.splice(i, 1);
      if (what === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      if (what === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
      if (what === 'change') {
        const text = prompt('Nouvelle action pour cette scène (une commande, ex. « Va à Rome », « Montre ses lieux », « Ouvre les jeux ») :');
        if (!text?.trim()) return;
        const shots = await sceneShots(text, s.duration);
        if (!shots) return;
        shots[0].purpose = s.purpose; list.splice(i, 1, ...shots);
      }
      renumber(); renderTimeline();
    });
    ui.timeline.append(li); t += s.duration;
  });
  const target = scenario.target ? ` / ${scenario.target} s demandées` : '';
  ui.total.textContent = `${total(scenario).toFixed(0)} s${target} · ${scenario.shots.length} scènes · ${scenario.aspect} · ${STYLES[scenario.style]?.label || scenario.style}`;
  ui.notes.textContent = (scenario.notes || []).join(' ');
  save(); refresh();
}
function renumber() { scenario.shots.forEach((s, i) => { s.id = `s${String(i + 1).padStart(2, '0')}`; }); }

/** Une commande en français → les scènes correspondantes, si elle existe. */
async function sceneShots(text, duration) {
  const { report, shots } = await dryCommand(text);
  if (!report.ok || !shots.length) { alert(`Commande non reconnue : « ${text} ». Voir « Toutes les commandes » dans « Piloter la carte ».`); return null; }
  const style = STYLES[scenario?.style] || STYLES.documentary; const planner = new Planner(data, sm?.memory);
  const caps = new Realisateur(data);
  const out = [];
  for (const sh of shots) {
    const shot = { id: '', action: sh.action, params: { ...(sh.params || {}) }, label: planner.describe({ action: sh.action, params: sh.params || {} }), purpose: 'Ajout', priority: 1, weight: 1,
      duration: sh.duration || +((Planner.natural(sh.action, style, false) ?? 2) / (scenario?.speed || 1) + (sh.action === 'show_profile' ? 2 : 1)).toFixed(1) };
    shot.caption = await caps.captionFor(shot, scenario || {});
    out.push(shot);
  }
  if (duration && out.length === 1) out[0].duration = duration;
  return out;
}

/** Ajoute des plans testés dans le pilotage, avant la conclusion du storyboard. */
function addShots(shots) {
  if (!scenario) scenario = { request: ui.request.value.trim(), shots: [], style: ui.style.value === 'auto' ? 'documentary' : ui.style.value, speed: 1, aspect: ui.aspect.value, target: null, notes: [], captions: ui.captions.checked };
  const style = STYLES[scenario.style] || STYLES.documentary;
  const at = scenario.shots.length && /^Conclusion/.test(scenario.shots.at(-1).purpose || '') ? scenario.shots.length - 1 : scenario.shots.length;
  const added = [];
  for (const shot of shots) {
    if (!scenario.shots.length && shot.action === 'back_to_world') shot.action = 'establish_world';
    const natural = Planner.natural(shot.action, style, false) ?? 2;
    added.push({ id: '', action: shot.action, params: shot.params || {}, purpose: 'Ajout', priority: 1, weight: 1,
      duration: shot.duration || +(natural / (scenario.speed || 1) + (shot.action === 'show_profile' ? 2 : 1)).toFixed(1),
      label: new Planner(data, sm?.memory).describe({ action: shot.action, params: shot.params || {} }) });
  }
  scenario.shots.splice(at, 0, ...added);
  if (scenario.target) scenario.target = Math.round(total(scenario));
  renumber(); renderTimeline();
  log(`Ajouté au scénario : ${shots.map((s) => new Planner(data).describe({ ...s, params: s.params || {} })).join(', ')}`);
}

function markShot(id, now, rep) {
  for (const li of ui.timeline.children) {
    if (now !== null) li.classList.toggle('is-now', li.dataset.id === id);
    if (li.dataset.id === id) {
      const st = li.querySelector('.st');
      if (rep) { st.textContent = rep.ok ? '✓' : '✗'; st.className = `st ${rep.ok ? 'ok' : 'bad'}`; st.title = rep.detail || ''; }
      else if (now) st.textContent = '…';
    }
  }
}

/**
 * Le réalisateur : demande → réflexion → 3 storyboards → vérification. Les
 * étapes s'affichent au fur et à mesure ; la carte n'est pas touchée (une
 * vidéo peut être en train de se fabriquer pendant ce temps).
 */
async function plan() {
  const text = ui.request.value.trim();
  if (!text || generating) return null;
  generating = true; refresh();
  try { await dataReady; } catch (e) { generating = false; refresh(); log(`Données SanctiMaps indisponibles : ${e.message}`); return null; }
  ui.steps.hidden = false; ui.steps.replaceChildren();
  ui.versions.hidden = ui.reasoning.hidden = ui.checks.hidden = true;
  const steps = new Map();
  const onStep = async (key, line) => {
    const base = key.replace(/-ok$/, '');
    let li = steps.get(base);
    if (!li) { li = document.createElement('li'); steps.set(base, li); ui.steps.append(li); }
    li.textContent = line; li.classList.toggle('is-wait', !key.endsWith('-ok'));
    // Laisser l'écran se redessiner entre deux étapes.
    await new Promise((r) => setTimeout(r, key.endsWith('-ok') ? 60 : 30));
  };
  try {
    // Une graine nouvelle à chaque génération, et les accroches récentes à éviter : jamais deux fois la même vidéo.
    const r = new Realisateur(data, { dryCommand, memory: sm?.memory, seed: (Date.now() ^ (Math.random() * 2 ** 32)) >>> 0, avoid: recentLines() });
    directed = await r.direct(text, { aspect: ui.aspect.value, style: ui.style.value }, onStep);
    rememberLines(directed.variants[directed.recommended]?.voice?.used);
    for (const v of Object.values(directed.variants)) { v.captions = ui.captions.checked; v.cursor = ui.cursor.checked; }
    // Musique demandée : la case se coche ; voix off demandée : le bouton le rappelle.
    if (directed.brief.music) ui.music.checked = true;
    if (directed.brief.voice && !voiceTake) showVoiceState('Voix off demandée : touchez « 🎙️ Enregistrer la voix off » pour la dire sur le storyboard.');
    await onStep('ready', '▶ Storyboard prêt : prévisualisez, améliorez ou exportez.');
    steps.get('ready').classList.remove('is-wait');
    chooseVariant(directed.recommended);
    renderReasoning();
    log(`Réalisateur : ${directed.variants[directed.recommended].shots.length} scènes, ${total(scenario).toFixed(0)} s, version ${VARIANTS[directed.recommended].label.toLowerCase()}.`);
    return scenario;
  } catch (e) {
    await onStep('error', `⚠️ ${e.message}`);
    log(`Réalisateur : échec (${e.message}).`);
    return null;
  } finally { generating = false; refresh(); }
}

/** Une des trois versions devient le storyboard. */
function chooseVariant(name) {
  if (!directed?.variants[name]) return;
  scenario = JSON.parse(JSON.stringify(directed.variants[name]));
  scenario.title = scenario.title || ui.request.value.split(/[.:]/)[0].trim().slice(0, 80);
  if (scenario.aspect !== ui.aspect.value) ui.aspect.value = scenario.aspect;
  // La scène suit le format choisi, sauf si une vidéo est en cours de fabrication.
  if (stageAspect !== scenario.aspect && !rendering && !busy && sm) { setBusy(true); loadStage(scenario.aspect).finally(() => setBusy(false)); }
  ui.versions.replaceChildren();
  for (const [key, V] of Object.entries(VARIANTS)) {
    const v = directed.variants[key];
    const b = document.createElement('button');
    b.className = key === name ? 'is-on' : '';
    b.innerHTML = `${key === directed.recommended ? '<span class="reco">Recommandée</span>' : ''}<b></b><small></small>`;
    b.querySelector('b').textContent = V.label;
    b.querySelector('small').textContent = `${v.shots.length} scènes · ${STYLES[v.style]?.label || v.style}`;
    b.title = V.desc;
    b.addEventListener('click', () => chooseVariant(key));
    ui.versions.append(b);
  }
  ui.versions.hidden = false;
  renderChecks(directed.checks[name]);
  renderTimeline();
}

function renderReasoning() {
  const dl = ui.reasoning.querySelector('dl'); dl.replaceChildren();
  for (const { q, a } of directed.reasoning) {
    const dt = document.createElement('dt'); dt.textContent = q;
    const dd = document.createElement('dd'); dd.textContent = a;
    dl.append(dt, dd);
  }
  ui.reasoning.hidden = false;
}

function renderChecks(checks, extra = []) {
  const ul = ui.checks.querySelector('ul'); ul.replaceChildren();
  for (const c of [...extra, ...(checks || [])]) {
    const li = document.createElement('li');
    li.className = c.ok ? '' : 'warn';
    li.textContent = `${c.ok ? (c.fixed ? '🔧' : '✅') : '⚠️'} ${c.text}`;
    ul.append(li);
  }
  ui.checks.hidden = !ul.children.length;
  ui.checks.querySelector('summary').textContent = `Vérification${(checks || []).some((c) => !c.ok) ? ' (réserves)' : ''}`;
}

/** « ✨ Améliorer » : même sujet, meilleur rythme, introduction et conclusion soignées. */
async function improveScenario() {
  if (!scenario?.shots?.length || generating) return;
  const r = new Realisateur(data, { dryCommand, memory: sm?.memory, avoid: [...recentLines(), ...(scenario.voice?.used || [])] });
  const changes = await r.improve(scenario);
  rememberLines(scenario.voice?.used);
  renderTimeline();
  renderChecks([], changes.map((text) => ({ ok: true, fixed: !/déjà équilibré/.test(text), text })));
  ui.checks.hidden = false; ui.checks.open = true;
  log(`Améliorer : ${changes.join(' ')}`);
}

/** Répétition hors champ : chaque scène est essayée sur la carte ; les impossibles sont retirées. */
async function rehearse(scn = scenario) {
  overlay('<div>Répétition : l\'agent vérifie chaque plan avant de filmer…</div>');
  ui.overlay.style.background = 'rgba(20,14,8,.25)';
  playingScn = scn;
  const elapsed = {};
  const hook = director.hooks.onReport;
  director.hooks.onReport = (shot, rep, reh, secs) => { elapsed[shot.id] = secs; hook(shot, rep, reh, secs); };
  let reports;
  try { reports = await director.play(scn, { rehearsal: true }); } finally { director.hooks.onReport = hook; }
  ui.overlay.style.background = '';
  const failed = scn.shots.filter((s) => !reports[s.id]?.ok);
  if (failed.length) {
    const removed = failed.reduce((a, s) => a + s.duration, 0);
    scn.shots = scn.shots.filter((s) => reports[s.id]?.ok);
    // Le temps des scènes impossibles va aux scènes voisines les plus importantes.
    const keep = scn.shots.filter((s) => s.action === 'show_profile')[0] || scn.shots.at(-1);
    if (keep) keep.duration = +(keep.duration + removed).toFixed(1);
    scn.notes = [...(scn.notes || []), `Scènes impossibles sur la carte, retirées : ${failed.map((s) => s.label).join(', ')}.`];
    if (scn === scenario) renderTimeline();
    log(`Répétition : ${failed.length} scène(s) impossible(s) retirée(s) — ${failed.map((s) => `${s.label} (${reports[s.id]?.detail || 'échec'})`).join(' ; ')}.`);
  }
  // Les durées réelles mesurées pendant la répétition recalent le minutage.
  if (scn.shots.length && scn.target) {
    const before = total(scn);
    const after = new Realisateur(data).retime(scn, elapsed);
    if (Math.abs(after - before) > 0.05 || scn.shots.some((s) => elapsed[s.id] > s.duration)) log(`Minutage recalé sur les durées réelles : ${after.toFixed(1)} s (demandé : ${scn.target} s).`);
    if (scn === scenario) renderTimeline();
  }
  overlay('');
  return scn.shots.length > 0;
}

/** Titre à l'écran : dessiné dans la vidéo pendant un rendu, affiché par-dessus la carte pendant l'aperçu. */
let captionTimer = null;
// Pendant qu'une fiche est ouverte (elle occupe le bas de l'écran), le titre passe en haut.
const FICHE_SHOTS = new Set(['open_saint', 'show_profile', 'show_lieux', 'show_croises', 'open_list_item', 'open_apparition', 'open_marker']);
function showCaption(shot) {
  // Un message demandé (« Découvrez SanctiMaps ») s'affiche même titres décochés.
  const on = (playingScn?.captions !== false || shot.caption?.force) && shot.caption?.title;
  // En haut : pendant une fiche, pour le texte d'accroche, et quand les sous-titres occupent le bas.
  const top = FICHE_SHOTS.has(shot.action) || !!shot.caption?.top || !!(rendering && subtitleClips);
  if (rendering && activeRenderer) { activeRenderer.setCaption(on ? { ...shot.caption, top } : null, shot.duration); return; }
  clearTimeout(captionTimer);
  ui.caption.classList.toggle('top', top);
  if (!on) { ui.caption.hidden = true; return; }
  ui.caption.querySelector('b').textContent = shot.caption.title;
  ui.caption.querySelector('span').textContent = shot.caption.sub || '';
  ui.caption.hidden = false;
  captionTimer = setTimeout(() => { ui.caption.hidden = true; }, Math.max(800, shot.duration * 1000 - 400));
}

async function countdown(n, text) {
  for (let i = n; i > 0; i--) { overlay(`<div><div class="big">${i}</div><p>${text}</p></div>`); await new Promise((r) => setTimeout(r, 1000)); }
  overlay('');
}

async function captureTab() {
  if (busy || rendering) return;
  setBusy(true);
  let recorder = null;
  try {
    if (!scenario?.shots?.length) await plan();
    if (!scenario) return;
    playingScn = scenario;
    // La permission de capture doit suivre le clic : on la demande d'abord.
    if (canRecord()) {
      recorder = new StageRecorder(ui.stage);
      try {
        const cropped = await recorder.prepare();
        if (!cropped) log('Capture sans rognage : choisissez cet onglet ; la vidéo contiendra toute la page.');
      } catch (e) { recorder = null; log(`Capture refusée (${e.message}) : passage en mode plein écran.`); }
    }
    if (!(await rehearse())) { log('Aucun plan réalisable.'); return; }
    await loadStage();
    for (const s of scenario.shots) markShot(s.id, null, null);
    if (recorder) {
      // La scène occupe toute la fenêtre pendant le tournage : la capture a la
      // définition de l'écran, pas celle de la vignette.
      document.body.classList.add('shooting'); layout();
      await Promise.all([countdown(3, 'Tournage'), recorder.probe()]);
      if (!recorder.mime) throw new Error("ce navigateur ne sait pas enregistrer la vidéo de l'onglet");
      recorder.start();
      await clock.wait(400);
      await director.play(scenario);
      await clock.wait(300);
      const out = await recorder.stop();
      if (out) out.seconds = total(scenario);
      document.body.classList.remove('shooting'); layout();
      if (!out || out.blob.size < 20000) throw new Error(`enregistrement vide (${recorder.mime || 'format inconnu'}) : essayez Chrome ou Edge à jour`);
      await showResult(out);
    } else {
      document.body.classList.add('shooting'); layout();
      await countdown(5, "Lancez maintenant l'enregistrement de l'écran (Centre de contrôle).");
      await director.play(scenario);
      overlay('<div>Fin. Arrêtez l\'enregistrement de l\'écran.<br><br><button id="leave">Revenir au studio</button></div>');
      await new Promise((r) => $('#leave').addEventListener('click', r, { once: true }));
      overlay(''); document.body.classList.remove('shooting'); layout();
    }
  } catch (e) {
    log(`Échec : ${e.message}`); overlay('');
    document.body.classList.remove('shooting'); layout();
  } finally {
    if (recorder?.rec?.state === 'recording') await recorder.stop();
    setBusy(false);
  }
}

function untilVisible() {
  return new Promise((resolve) => {
    if (!document.hidden) return resolve();
    const on = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', on); resolve(); } };
    document.addEventListener('visibilitychange', on);
  });
}

// ===================================================== vidéos en arrière-plan
//
// Chaque vidéo à fabriquer est une tâche rangée sur l'appareil (IndexedDB) :
// en attente → préparation des scènes → génération (images) → assemblage du
// MP4 → finalisation → bibliothèque. Une seule tâche à la fois (un téléphone
// ne fabrique pas deux vidéos en même temps), les autres attendent leur tour.
// Une tâche survit à une page mise en pause ou fermée : elle reprend à la
// dernière image rangée.

const STATUS = { queued: 'En attente', preparing: 'Préparation des scènes', voice: 'Voix off', rendering: 'Génération', encoding: 'Assemblage de la vidéo', finalizing: 'Finalisation' };
const progress = new Map(); // id → { pct, label } en direct
let cancelId = null, pauseId = null, queueRunning = false;
/** Annulation ou pause demandée pour la vidéo en cours : on l'arrête à la prochaine image. */
function stopCheck(id, renderFailure) {
  if (cancelId && (!id || cancelId === id)) throw Object.assign(new Error('vidéo annulée'), { renderFailure, fatal: true, cancelled: true });
  if (pauseId && (!id || pauseId === id)) throw Object.assign(new Error('vidéo en pause'), { renderFailure, fatal: true, paused: true });
}
function pauseCurrent() {
  const id = [...progress.keys()][0];
  if (!rendering || !id) return;
  pauseId = id; toast('Mise en pause…', [], 2500);
}

function newJob(scn, title) {
  return { id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`, created: Date.now(), updated: Date.now(),
    title: (title || scn.title || 'Vidéo SanctiMaps').trim().slice(0, 80), scenario: JSON.parse(JSON.stringify(scn)), aspect: scn.aspect || ui.aspect.value,
    fps: 30, framesDone: 0, expected: total(scn), thumb: null, status: 'queued',
    // Le son : la musique composée par le studio, et la voix off enregistrée pour ce storyboard.
    music: !!ui.music.checked, voice: voiceTake?.blob || null,
    // La voix off IA (si réglée) ; une voix enregistrée soi-même passe avant.
    aiVoice: !voiceTake && !!ui.aiVoice.checked && !scn.voice?.off, subtitles: !!ui.subtitles.checked };
}

/** « 🎬 Exporter » : la vidéo rejoint la file et se fabrique en arrière-plan. */
async function exportVideo({ gesture = true } = {}) {
  if (!canRender()) {
    log("Ce navigateur ne sait pas fabriquer la vidéo (WebCodecs absent : iOS 16.4 ou plus récent requis). Passage en mode plein écran.");
    return captureTab();
  }
  // Tout de suite, dans le toucher : le son qui garde la page éveillée en arrière-plan.
  if (gesture && !keepAlive.active) keepAlive.start(`SanctiMaps — ${(scenario?.title || ui.request.value || 'vidéo').slice(0, 40)}`);
  if (!scenario?.shots?.length) await plan();
  if (!scenario?.shots?.length) return;
  const job = newJob(scenario);
  await library.saveJob(job);
  log(`Vidéo ajoutée à la file : « ${job.title} » (${job.expected.toFixed(0)} s, ${job.aspect}).`);
  const waiting = (await library.jobs()).filter((j) => j.id !== job.id && !j.failed).length;
  toast(waiting ? `« ${job.title} » attend son tour (${waiting} vidéo${waiting > 1 ? 's' : ''} avant). Vous pouvez continuer à utiliser le studio.`
    : `« ${job.title} » se fabrique en arrière-plan. Vous pouvez continuer à utiliser le studio ou votre téléphone.`, [], 6000);
  await renderTasks();
  runQueue();
}

/** Fabrique les vidéos de la file, l'une après l'autre. */
async function runQueue() {
  if (queueRunning) return;
  queueRunning = true;
  let wakeLock = null;
  try {
    await stageReady;
    const tries = new Map(), marks = new Map();
    for (;;) {
      const all = await library.jobs().catch(() => []);
      // Les vidéos terminées sont seulement nettoyées, jamais refaites.
      for (const j of all.filter((x) => x.status === 'done')) await library.dropJob(j.id).catch(() => {});
      const jobs = all.filter((j) => !j.failed && !j.paused && j.status !== 'done').sort((x, y) => x.created - y.created);
      // Une tâche interrompue passe avant celles qui attendent.
      const next = jobs.find((j) => j.status !== 'queued') || jobs[0];
      if (!next) break;
      // Garde-fou : une vidéo qui n'avance plus du tout (même étape, même image)
      // après trois essais d'affilée s'arrête ; tant qu'elle avance, elle continue.
      const mark = `${next.status}:${next.framesDone}`;
      tries.set(next.id, marks.get(next.id) === mark ? (tries.get(next.id) || 0) + 1 : 1);
      marks.set(next.id, mark);
      if (tries.get(next.id) > 3) {
        next.failed = 'arrêtée après plusieurs essais (rien ne sera refait sans votre accord)';
        await library.saveJob(next).catch(() => {});
        log(`« ${next.title} » : arrêtée après plusieurs essais.`);
        continue;
      }
      while (busy) await new Promise((r) => setTimeout(r, 300));
      if (!wakeLock) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* pas de verrou */ } }
      await processJob(next);
    }
  } finally {
    queueRunning = false;
    wakeLock?.release().catch(() => {});
    keepAlive.stop();
    toast('', [], 0, 'resume');
    renderTasks();
  }
}

/** Une tâche, avec reprise automatique tant qu'elle avance. */
async function processJob(job) {
  rendering = true; refresh(); ui.resume.hidden = true;
  progress.set(job.id, { status: job.status, pct: null });
  heartbeat(job.id);
  renderTasks();
  if (!keepAlive.active) keepAlive.title = `SanctiMaps — ${job.title.slice(0, 40)}`;
  try {
    let saved = null, stalled = 0;
    for (let attempt = 1; ; attempt++) {
      const before = job.framesDone;
      try { saved = await renderJob(job); break; } catch (e) {
        activeRenderer?.abort(); activeRenderer = null; clock.endRender();
        if (e.cancelled || e.paused) throw e;
        log(`Incident : ${e.message}`);
        const fresh = (await library.jobs().catch(() => [])).find((j) => j.id === job.id);
        // L'incident reste visible dans « Vidéos en cours » (utile pour comprendre un souci sur le téléphone).
        // Deux incidents au même endroit : le téléphone manque sans doute de mémoire, on passe en mode allégé.
        if (fresh) {
          fresh.lastError = `${e.message} (vers ${(fresh.framesDone / 30).toFixed(1)} s)`;
          if (fresh.framesDone <= before && !fresh.light && stalled >= 0) { fresh.light = true; log('Deux incidents au même endroit : passage en mode allégé (moins de mémoire).'); }
          await library.saveJob(fresh).catch(() => {}); renderTasks();
        }
        // Déjà terminée (l'incident a eu lieu après le rangement) : on ne recommence surtout pas.
        if (!fresh || fresh.status === 'done') { saved = 'noplan'; break; }
        // Page en arrière-plan : le téléphone a coupé quelque chose (base, décodage) ;
        // on attend le retour dans Safari, puis on reprend sans rien demander.
        if (!e.fatal && document.hidden) {
          log('Le téléphone a interrompu le rendu en arrière-plan : il reprendra tout seul au retour dans Safari.');
          keepAlive.update('reprise au retour dans Safari', true);
          await untilVisible();
          job = fresh; attempt = 0; stalled = 0;
          continue;
        }
        // Tant qu'elle avance, on continue ; sinon, quelques essais de plus en plus espacés.
        stalled = fresh.framesDone > before ? 0 : stalled + 1;
        if (e.fatal || attempt >= 60 || stalled >= 6) throw e;
        job = fresh;
        log(`Reprise automatique à ${(job.framesDone / 30).toFixed(1)} s.`);
        await new Promise((r) => setTimeout(r, 800 * 2 ** Math.max(0, stalled - 1)));
      }
    }
    if (saved === 'noplan') return;
    if (saved === 'unsaved') { toast("La vidéo est prête, mais le téléphone a refusé de la ranger dans la bibliothèque (place insuffisante ?). Enregistrez-la maintenant depuis le lecteur.", [], 0); return; }
    if (saved) notifyDone(saved);
    await keepAlive.ding(saved ? `Vidéo prête — « ${job.title} »` : 'Vidéo prête — à enregistrer');
  } catch (e) {
    activeRenderer?.abort(); clock.endRender();
    if (e.cancelled) {
      await library.dropJob(job.id).catch(() => {});
      log(`Vidéo annulée : « ${job.title} ».`);
    } else if (e.paused) {
      job = (await library.jobs().catch(() => [])).find((j) => j.id === job.id) || job;
      job.paused = 'mise en pause'; await library.saveJob(job).catch(() => {});
      log(`Vidéo en pause : « ${job.title} ». Elle ne reprendra que si vous appuyez sur « Reprendre ».`);
    } else {
      log(`Échec : ${e.message}`);
      job = (await library.jobs().catch(() => [])).find((j) => j.id === job.id) || job;
      job.failed = e.message; job.failedFatal = !!e.fatal;
      await library.saveJob(job).catch(() => {});
      keepAlive.update('échec du rendu', true);
      notify('⚠️ Vidéo interrompue', `« ${job.title} » : ${e.message}. Ouvrez le studio pour la reprendre.`, './', `job-${job.id}`);
    }
  } finally {
    clock.endRender(); activeRenderer = null; cancelId = null; pauseId = null; playingScn = null; heartbeat(null); subtitleClips = null; shotStarts = null;
    rendering = false; progress.delete(job.id);
    overlay(''); ui.progress.hidden = true; ui.caption.hidden = true;
    refresh(); renderTasks();
  }
}

function setProgress(job, status, pct = null) {
  progress.set(job.id, { status, pct });
  const li = ui.taskList.querySelector(`[data-id="${job.id}"]`);
  if (!li) return;
  li.querySelector('.task-state').textContent = `${STATUS[status] || status}${pct != null ? ` — ${Math.floor(pct)} %` : ''}`;
  li.querySelector('.task-bar span').style.width = `${pct ?? 0}%`;
}

/** Une vidéo, de la préparation à la bibliothèque. Lève une erreur si quelque chose casse en route. */
async function renderJob(job) {
  if (job.status === 'done') { await library.dropJob(job.id).catch(() => {}); return 'noplan'; }
  const scn = job.scenario;
  playingScn = scn;
  if (job.status !== 'encoding') {
    // Répétition et chargement au pas à pas, eux aussi : rien ne dépend de l'écran.
    clock.beginRender(DRY, 30);
    if (job.status === 'queued' || job.status === 'preparing') {
      job.status = 'preparing'; job.updated = Date.now(); await library.saveJob(job);
      setProgress(job, 'preparing');
      keepAlive.update('préparation des scènes', true);
      log(`Vidéo « ${job.title} » : préparation des scènes.`);
      await loadStage(job.aspect, scn.style);
      if (!(await rehearse(scn))) { log('Aucune scène réalisable.'); await library.dropJob(job.id).catch(() => {}); return 'noplan'; }
      // Plus long que demandé (les mouvements réels de la carte prennent du
      // temps) : la caméra est accélérée et la répétition rejouée, deux fois au plus.
      for (let pass = 0; pass < 2 && scn.target && total(scn) > scn.target + 0.3; pass++) {
        const before = scn.speed || 1, next = Math.min(4, before * (total(scn) / scn.target) * 1.1);
        if (next < before * 1.05) break;
        scn.speed = +next.toFixed(3);
        log(`${total(scn).toFixed(1)} s pour ${scn.target} s demandées : caméra accélérée (×${scn.speed.toFixed(2)}), nouvelle répétition.`);
        await loadStage(job.aspect, scn.style);
        if (!(await rehearse(scn))) { log('Aucune scène réalisable.'); await library.dropJob(job.id).catch(() => {}); return 'noplan'; }
      }
      await prepareVoice(job, scn);
      job.scenario = scn;
    }
    await loadStage(job.aspect, scn.style);
    const [w, h] = OUTPUT[job.aspect];
    const expected = total(scn);
    if (job.status === 'preparing') {
      Object.assign(job, { width: w, height: h, expected, framesDone: 0, thumbAt: Math.round(expected * 30 * 0.4), status: 'rendering', updated: Date.now() });
      await library.saveJob(job);
    } else log(`Reprise de « ${job.title} » à ${(job.framesDone / 30).toFixed(1)} s : l'agent rejoue sans filmer jusque-là.`);
    if (job.light) log(`« ${job.title} » : mode allégé (moins de mémoire).`);
    // Plafond : la durée prévue, plus un quart et 5 s de marge. Au-delà, le
    // scénario s'arrête et la vidéo se termine, au lieu de tourner sans fin.
    // Garde-fou seulement : la durée demandée est tenue à l'assemblage (accéléré si besoin).
    const maxFrames = Math.round((expected * 1.25 + 5) * 30);
    const renderer = activeRenderer = new FrameRenderer(iframe, { width: w, height: h, fps: 30, skip: job.framesDone, thumbAt: job.thumb ? -1 : job.thumbAt, light: !!job.light, maxFrames,
      store: async (batch, thumb, done) => {
        const prevDone = job.framesDone, prevThumb = job.thumb;
        job.framesDone = done; job.updated = Date.now();
        if (thumb) job.thumb = thumb;
        // Un rangement refusé est retenté sur place (après le retour dans Safari si
        // la page est en arrière-plan) : sinon tout le rendu serait rejoué depuis 0.
        for (let k = 0; ; k++) {
          try { await library.putFrames(job, batch); return; } catch (e) {
            const full = e?.name === 'QuotaExceededError';
            if (full || k >= 5) {
              job.framesDone = prevDone; job.thumb = prevThumb;
              const err = new Error(full ? "plus de place sur l'appareil pour les images de la vidéo" : `images non rangées (${e?.message})`);
              err.fatal = full;
              throw err;
            }
            log(`Images non rangées (${e?.message}) : nouvel essai.`);
            if (document.hidden) await untilVisible();
            await new Promise((r) => setTimeout(r, 1000 * (k + 1)));
          }
        }
      } });
    renderer.onLimit = () => {
      log(`« ${job.title} » : durée prévue largement dépassée (${(maxFrames / 30).toFixed(0)} s) — fin de la vidéo ici.`);
      director.stop();
    };
    await renderer.start();
    renderer.cursorOf = () => (sm.useCursor ? { ...sm.cursor, now: clock.now() } : null);
    renderer.onWarn = (msg) => log(msg);
    ui.progress.hidden = false;
    let lastBeat = Date.now(), lastUi = 0, lastHeart = 0;
    const onFrame = () => {
      stopCheck(job.id, true);
      const now = Date.now();
      // Page suspendue par le téléphone ? On le dit au retour : le rendu, lui, repart.
      if (now - lastBeat > 20000) log(`Rendu en pause ${Math.round((now - lastBeat) / 1000)} s (page suspendue par le téléphone) : il reprend là où il était.`);
      lastBeat = now;
      if (now - lastUi < 250) return;
      if (now - lastHeart > 3000) { lastHeart = now; heartbeat(job.id); }
      lastUi = now;
      const t = renderer.frames / 30;
      const pct = Math.min(100, (t / expected) * 100);
      ui.progressFill.style.width = `${pct}%`;
      ui.progressText.textContent = renderer.frames < renderer.skip ? `Reprise ${t.toFixed(1)} / ${(renderer.skip / 30).toFixed(0)} s` : `Rendu ${t.toFixed(1)} / ${expected.toFixed(0)} s`;
      setProgress(job, 'rendering', pct);
      keepAlive.update(`${Math.floor(pct)} % — ${t.toFixed(0)} / ${expected.toFixed(0)} s`);
    };
    clock.listeners.add(onFrame);
    clock.beginRender(renderer, 30);
    const started = performance.now();
    shotStarts = {};
    subtitleClips = job.subtitles !== false && job.voiceClips?.length ? new Map(job.voiceClips.map((c) => [c.id, c.seconds])) : null;
    // Sans voix off : les phrases du script en sous-titres quand même, au rythme de la lecture.
    if (job.subtitles !== false && !subtitleClips) {
      const S = scn.shots, said = S.map((s, i) => (s.narration ? i : -1)).filter((i) => i >= 0);
      subtitleClips = new Map(said.map((i, k) => {
        const span = S.slice(i, said[k + 1] ?? S.length).reduce((a, s) => a + s.duration, 0);
        return [S[i].id, Math.max(1, Math.min(span, speechSeconds(S[i].narration)))];
      }));
      if (!subtitleClips.size) subtitleClips = null;
    }
    try {
      await director.play(scn);
    } finally {
      clock.endRender(); clock.listeners.delete(onFrame);
    }
    const done = await renderer.finish();
    job.frames = done.frames; job.framesDone = done.frames; job.status = 'encoding'; job.updated = Date.now();
    job.shotStarts = shotStarts; shotStarts = null; subtitleClips = null;
    // Vidéo accélérée à l'assemblage pour tenir la durée : les sous-titres suivent.
    const pace = job.target && !job.voiceClips?.length && done.frames / 30 > job.target + 0.1 ? job.target / (done.frames / 30) : 1;
    job.subs = (done.subs || []).map((x) => ({ text: x.text, from: x.from * pace, to: x.to * pace }));
    // La durée demandée : la vidéo filmée plus longue sera accélérée à l'assemblage pour y tenir exactement.
    job.target = scn.target || null;
    if (job.target && !job.voiceClips?.length && done.frames / 30 > job.target + 0.1) log(`Filmé : ${(done.frames / 30).toFixed(1)} s ; la vidéo est accélérée (×${(done.frames / 30 / job.target).toFixed(2)}) pour durer ${job.target} s, sans couper de scène.`);
    if (done.thumb && !job.thumb) job.thumb = done.thumb;
    await library.saveJob(job);
    log(`Images rendues : ${(done.frames / 30).toFixed(1)} s, ${w}×${h}, en ${((performance.now() - started) / 1000).toFixed(0)} s de calcul (${done.stats.cuts ? `${done.stats.cuts} relances de caméra, ` : ''}carte redessinée ${done.stats.mapRenders}×, ${done.stats.mapMs.toFixed(0)} ms/image, interface ${done.stats.overlayRenders}× ${done.stats.overlayMs.toFixed(0)} ms, ${(done.bytes / 1e6).toFixed(0)} Mo d'images).`);
  }
  const out = await assemble(job);
  setProgress(job, 'finalizing', 100);
  out.thumb = job.thumb;
  const saved = await showResult(out, job);
  // Terminée : c'est noté tout de suite, et quoi qu'il arrive ensuite, la
  // vidéo ne sera jamais refabriquée. Ses images de travail sont effacées.
  job.status = 'done'; job.libraryId = saved?.id || null; job.updated = Date.now();
  try { await library.saveJob(job); } catch { /* le nettoyage ci-dessous suffit */ }
  try { await library.dropJob(job.id); } catch (e) { log(`Nettoyage des images reporté (${e.message}).`); }
  return saved || 'unsaved';
}

/**
 * Le MP4, à partir des images rangées. Si l'encodeur vidéo est refusé pendant
 * que la page est en arrière-plan, l'assemblage se fait au retour dans Safari.
 */
async function assemble(job) {
  ui.progress.hidden = false;
  for (let attempt = 0; ; attempt++) {
    try {
      const t0 = performance.now();
      const out = await encodeJob(library, job, (i, n) => {
        stopCheck(job.id, false);
        const pct = Math.round((i / n) * 100);
        ui.progressFill.style.width = `${pct}%`;
        ui.progressText.textContent = `Assemblage du MP4 ${pct} %`;
        setProgress(job, 'encoding', pct);
        keepAlive.update(`assemblage du MP4 — ${pct} %`);
      });
      log(`MP4 assemblé : ${out.seconds.toFixed(1)} s, ${out.codec === 'avc' ? 'H.264' : 'VP9'}${out.sound ? `, son : ${out.sound}` : ''}, ${(out.blob.size / 1e6).toFixed(1)} Mo, en ${((performance.now() - t0) / 1000).toFixed(0)} s.`);
      if (out.soundNote) log(`Son : ${out.soundNote}.`);
      return out;
    } catch (e) {
      if (e.cancelled || attempt >= 3) throw e;
      if (document.hidden) {
        log(`Assemblage interrompu en arrière-plan (${e.message}) : il reprendra au retour dans Safari.`);
        keepAlive.update('revenez dans Safari pour terminer', true);
        await untilVisible();
      } else await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** Les vidéos en cours et en attente, toujours à jour, même après réouverture. */
async function renderTasks() {
  const jobs = (await library.jobs().catch(() => [])).filter((j) => j.status !== 'done').sort((x, y) => x.created - y.created);
  ui.taskList.replaceChildren();
  for (const job of jobs) {
    const li = document.createElement('li'); li.dataset.id = job.id;
    if (job.failed) li.className = 'is-failed';
    li.innerHTML = `<div class="task-title"></div><div class="task-state"></div><div class="task-bar"><span></span></div><div class="task-actions"></div>`;
    li.querySelector('.task-title').textContent = `${job.title} · ${Math.round(job.expected || 0)} s · ${job.aspect}`;
    const live = progress.get(job.id);
    const pct = live?.pct ?? (job.expected ? Math.min(100, (job.framesDone / 30 / job.expected) * 100) : 0);
    li.querySelector('.task-state').textContent = job.paused ? `En pause : ${job.paused}` : job.failed ? `Interrompue : ${job.failed}`
      : `${STATUS[live?.status || job.status] || job.status}${(live?.status || job.status) !== 'queued' && pct ? ` — ${Math.floor(pct)} %` : ''}${queueRunning && !live && job.status !== 'queued' ? ' — reprise automatique dès que la carte est chargée…' : ''}`;
    li.querySelector('.task-bar span').style.width = `${pct}%`;
    if (job.lastError && !job.failed) li.querySelector('.task-bar').insertAdjacentHTML('afterend', '<div class="task-state task-err"></div>'), li.querySelector('.task-err').textContent = `Dernier incident : ${job.lastError}`;
    const actions = li.querySelector('.task-actions');
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.className = `mini ${cls}`; b.textContent = label; b.addEventListener('click', fn); actions.append(b); };
    if (job.failed || job.paused) {
      btn('▶ Reprendre', async () => { if (!keepAlive.active) keepAlive.start(`SanctiMaps — ${job.title.slice(0, 40)}`); delete job.failed; delete job.paused; job.stuck = 0; job.crashes = 0; await library.saveJob(job); renderTasks(); runQueue(); }, 'primary');
    } else if (rendering && progress.has(job.id)) {
      btn('⏸ Pause', pauseCurrent);
    } else if (!queueRunning && !rendering) {
      btn('Lancer', () => { if (!keepAlive.active) keepAlive.start(`SanctiMaps — ${job.title.slice(0, 40)}`); runQueue(); }, 'primary');
    }
    btn(rendering && progress.has(job.id) ? 'Annuler' : 'Retirer', async () => {
      if (!confirm(`Annuler la vidéo « ${job.title} » ?`)) return;
      if (rendering && progress.has(job.id)) { cancelId = job.id; toast('Annulation…', [], 3000); return; }
      await library.dropJob(job.id); renderTasks();
    }, 'del');
    ui.taskList.append(li);
  }
  ui.tasks.hidden = !jobs.length;
}

/**
 * Page rechargée par Safari au milieu d'un rendu : il repart tout seul, sans
 * bouton. Seul un rendu qui casse deux fois de suite au même endroit attend
 * qu'on décide (fenêtre « Rendu interrompu »).
 */
let resumedAutomatically = false;

// Battement de cœur de la vidéo en cours, gardé sur l'appareil : au
// démarrage suivant, il dit si la page a été fermée proprement, tuée en
// arrière-plan, ou rechargée de force pendant qu'on la regardait (plantage).
const BEAT = 'sanctimaps-studio.battement';
const previousBeat = (() => { try { return JSON.parse(localStorage.getItem(BEAT) || 'null'); } catch { return null; } })();
function heartbeat(id, extra = {}) {
  try {
    if (!id) localStorage.removeItem(BEAT);
    else localStorage.setItem(BEAT, JSON.stringify({ id, at: Date.now(), hidden: document.hidden, ...extra }));
  } catch { /* sans stockage */ }
}
window.addEventListener('pagehide', () => { const id = rendering && [...progress.keys()][0]; if (id) heartbeat(id, { clean: true }); });
document.addEventListener('visibilitychange', () => { const id = rendering && [...progress.keys()][0]; if (id) heartbeat(id); });

async function autoResume() {
  let all = await library.jobs().catch(() => []);
  for (const j of all.filter((x) => x.status === 'done')) await library.dropJob(j.id).catch(() => {});
  all = all.filter((j) => j.status !== 'done');
  // La page a été rechargée de force pendant qu'on regardait la fabrication
  // (sans fermeture propre, écran allumé) : le téléphone a sans doute manqué
  // de mémoire. Deux fois de suite sans avancer, la vidéo se met en pause :
  // l'application s'ouvre normalement au lieu de recommencer en boucle.
  const crashed = previousBeat && !previousBeat.clean && !previousBeat.hidden && Date.now() - previousBeat.at < 10 * 60e3
    && all.find((j) => j.id === previousBeat.id);
  heartbeat(null);
  if (crashed) {
    const j = crashed;
    j.crashes = (j.crashFrames != null && j.framesDone < j.crashFrames + 90) ? (j.crashes || 0) + 1 : 1;
    j.crashFrames = j.framesDone;
    log(`Au dernier passage, la page a été rechargée pendant la fabrication de « ${j.title} » (${j.crashes}).`);
    // Premier rechargement : on retente en mode allégé (moins de mémoire) ; s'il
    // ne suffit pas, la vidéo se met en pause.
    if (!j.light) { j.light = true; j.crashes = 0; log(`« ${j.title} » : reprise en mode allégé (moins de mémoire).`); }
    else if (j.crashes >= 2) {
      j.paused = 'le téléphone a rechargé la page plusieurs fois pendant la fabrication (mémoire insuffisante ?)';
      log(`« ${j.title} » mise en pause pour que l'application reste utilisable. Fermez d'autres onglets ou applications, puis « Reprendre ».`);
    }
    await library.saveJob(j).catch(() => {});
  }
  all = all.filter((j) => !j.paused);
  const RANK = { queued: 0, preparing: 1, rendering: 2, encoding: 3 };
  for (const job of all) {
    if (job.status === 'queued') continue;
    // A-t-elle avancé depuis la dernière ouverture du site ? (étape ou images)
    const key = (RANK[job.status] || 0) * 1e7 + (job.framesDone || 0);
    const progressed = job.reloadKey === undefined || key > job.reloadKey;
    job.stuck = progressed ? 0 : (job.stuck || 0) + 1;
    job.reloadKey = key;
    // Une interruption ordinaire (page fermée, téléphone en veille) se reprend
    // toute seule ; seule une vidéo bloquée au même endroit plusieurs fois de
    // suite, ou une erreur sans remède (plus de place), attend votre décision.
    if (job.failed && !job.failedFatal && job.stuck < 4) { delete job.failed; }
    await library.saveJob(job).catch(() => {});
  }
  const jobs = all.filter((j) => !j.failed && (j.stuck || 0) < 4);
  const blocked = all.find((j) => !j.failed && (j.stuck || 0) >= 4);
  if (blocked) {
    blocked.failed = 'arrêtée au même endroit plusieurs fois de suite';
    await library.saveJob(blocked).catch(() => {});
  }
  if (!jobs.length) { await renderTasks(); return; }
  resumedAutomatically = true;
  // La reprise démarre toute seule (jamais de « Lancer » à presser), un
  // instant après l'ouverture : l'application s'affiche d'abord.
  setTimeout(runQueue, 2500);
  await renderTasks();
  const job = jobs.find((j) => j.status !== 'queued');
  toast(`${job ? 'La vidéo en cours reprend toute seule.' : `${jobs.length} vidéo${jobs.length > 1 ? 's' : ''} en attente : la fabrication reprend toute seule.`} Touchez l'écran une fois : elle pourra alors continuer si vous quittez Safari.`, [], 0, 'resume');
  // Le son qui garde la page éveillée en arrière-plan ne peut partir que d'un toucher.
  document.addEventListener('pointerdown', () => { if (rendering || queueRunning) keepAlive.start(`SanctiMaps — ${(job || jobs[0]).title.slice(0, 40)}`); toast('', [], 0, 'resume'); }, { once: true, capture: true });
}

/**
 * Messages discrets en bas de l'écran, avec des boutons au besoin ; ils ne
 * bloquent rien et disparaissent seuls (``ms``) ou d'un toucher sur ✕.
 */
let toastTimer = null, toastKind = null;
function toast(text, actions = [], ms = 0, kind = null) {
  if (!text) { if (!kind || kind === toastKind) { ui.toast.hidden = true; toastKind = null; } return; }
  clearTimeout(toastTimer); toastKind = kind;
  ui.toast.replaceChildren();
  const close = document.createElement('button'); close.className = 'toast-close'; close.textContent = '✕'; close.setAttribute('aria-label', 'Fermer');
  close.addEventListener('click', () => { ui.toast.hidden = true; });
  const p = document.createElement('div'); p.textContent = text;
  ui.toast.append(close, p);
  if (actions.length) {
    const row = document.createElement('div'); row.className = 'toast-actions';
    for (const a of actions) {
      const b = document.createElement('button'); b.textContent = a.label; if (a.primary) b.className = 'primary';
      b.addEventListener('click', () => { a.run(); ui.toast.hidden = true; });
      row.append(b);
    }
    ui.toast.append(row);
  }
  ui.toast.hidden = false;
  if (ms) toastTimer = setTimeout(() => { ui.toast.hidden = true; }, ms);
}

/**
 * Vidéo terminée : elle est déjà rangée dans la bibliothèque de l'application.
 * Ordinateur : le fichier est aussi téléchargé tout seul. iPhone / iPad :
 * Safari n'ouvre « Enregistrer la vidéo » (Photos) qu'après un toucher, donc un
 * bouton « 📲 Enregistrer sur mon téléphone » le fait, ici et dans la
 * bibliothèque. Les vidéos pas encore mises sur le téléphone sont notées sur
 * l'appareil, et marquées dans la bibliothèque.
 */
const TO_SAVE = 'sanctimaps-studio.a-enregistrer';
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function pendingSaves() { try { return JSON.parse(localStorage.getItem(TO_SAVE) || '[]'); } catch { return []; } }
function setPendingSaves(ids) { try { localStorage.setItem(TO_SAVE, JSON.stringify([...new Set(ids)])); } catch { /* sans stockage */ } }
function markSaved(id) { setPendingSaves(pendingSaves().filter((i) => i !== id)); renderLibrary(); }
/** Les vidéos de la bibliothèque déjà lues : le partage part sans attente, dans le toucher. */
const known = new Map();

function notifyDone(item) {
  known.set(item.id, item);
  // Notification sur le téléphone (studio en arrière-plan, écran verrouillé) : la toucher rouvre cette vidéo.
  notify('✅ Vidéo terminée', `« ${item.title} » (${Math.round(item.seconds || 0)} s) est prête dans le studio.`, `./?video=${encodeURIComponent(item.id)}`, `video-${item.id}`);
  // La vidéo et son texte pour CapCut s'affichent tout de suite, sous le studio.
  playItem(item);
  if (!IOS) {
    // Ordinateur : téléchargement direct, sans rien demander.
    const a = document.createElement('a'); a.href = URL.createObjectURL(item.blob); a.download = fileName(item);
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    log(`Vidéo enregistrée automatiquement : ${a.download} (dossier Téléchargements).`);
    toast(`✅ Vidéo terminée : « ${item.title} ». Elle est dans la bibliothèque et dans vos téléchargements.`, [
      { label: '▶ Ouvrir', primary: true, run: async () => playItem(await library.get(item.id)) },
      { label: '📋 Texte pour CapCut', run: async () => playItem(await library.get(item.id)) },
    ]);
    return;
  }
  setPendingSaves([...pendingSaves(), item.id]);
  renderLibrary();
  toast(`✅ Vidéo terminée : « ${item.title} ». Elle est enregistrée dans l'application (bibliothèque).`, [
    { label: '📲 Enregistrer sur mon téléphone', primary: true, run: () => saveToDevice(item.id) },
    { label: '▶ Ouvrir', run: async () => playItem(await library.get(item.id)) },
    { label: '📋 Texte pour CapCut', run: async () => playItem(await library.get(item.id)) },
  ]);
}

/** Au retour dans l'application : rappelle les vidéos pas encore mises sur le téléphone. */
async function remindPendingSaves() {
  if (!IOS) return;
  const items = (await Promise.all(pendingSaves().map((i) => library.get(i).catch(() => null)))).filter((it) => it?.blob);
  setPendingSaves(items.map((it) => it.id));
  if (!items.length) return;
  for (const it of items) known.set(it.id, it);
  const last = items[items.length - 1];
  toast(`${items.length > 1 ? `${items.length} vidéos terminées sont` : `« ${last.title} » est`} dans l'application, pas encore sur le téléphone.`, [
    { label: '📲 Enregistrer sur mon téléphone', primary: true, run: () => saveToDevice(last.id) },
  ]);
}

/** Enregistrer sur l'appareil : feuille de partage (iPhone : « Enregistrer la vidéo »), sinon téléchargement. */
async function saveToDevice(id) {
  // La vidéo déjà connue est partagée tout de suite, sans attente : Safari
  // n'ouvre la feuille de partage que pendant le toucher.
  const full = known.get(id)?.blob ? known.get(id) : await library.get(id);
  const file = new File([full.blob], fileName(full), { type: full.blob.type || 'video/mp4' });
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file], title: full.title })
      .then(() => { markSaved(id); log(`« ${full.title} » envoyée vers le téléphone.`); })
      .catch(() => {});
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(full.blob); a.download = fileName(full); a.click();
    markSaved(id);
  }
}

ui.progressPause.addEventListener('click', pauseCurrent);
ui.resumeGo.addEventListener('click', async () => {
  // Le son qui garde la page éveillée doit partir dans ce toucher.
  keepAlive.start('SanctiMaps — reprise du rendu');
  const job = (await library.jobs()).find((j) => j.id === ui.resume.dataset.id);
  ui.resume.hidden = true;
  if (job) { job.stuck = 0; delete job.failed; await library.saveJob(job); }
  runQueue();
});
ui.resumeDrop.addEventListener('click', async () => {
  await library.dropJob(ui.resume.dataset.id).catch(() => {});
  ui.resume.hidden = true;
  log('Rendu interrompu abandonné.');
  renderTasks();
  runQueue();
});

// Ce que le téléphone fait de la page pendant un rendu, noté dans le journal.
for (const [target, type, text] of [[window, 'pagehide', 'Safari quitte la page'], [window, 'pageshow', 'Safari rouvre la page'],
  [document, 'freeze', 'Safari gèle la page'], [document, 'resume', 'Safari dégèle la page']]) {
  target.addEventListener(type, () => { if (rendering) log(`${text} (${ui.progressText.textContent || 'préparation'}).`); });
}

// Retour sur le site (onglet réaffiché, page restaurée) : s'il reste des
// vidéos à faire et que rien ne tourne, la fabrication repart d'elle-même.
async function resumeIfWaiting() {
  if (document.hidden || queueRunning || rendering) return;
  const jobs = (await library.jobs().catch(() => [])).filter((j) => j.status !== 'done');
  // Une vidéo interrompue par un incident ordinaire repart aussi (trois fois au plus sans avancer).
  for (const j of jobs) {
    if (!j.failed || j.failedFatal || j.paused) continue;
    if (j.retryKey !== j.framesDone) { j.retryKey = j.framesDone; j.retries = 0; }
    j.retries = (j.retries || 0) + 1;
    if (j.retries <= 3) { delete j.failed; await library.saveJob(j).catch(() => {}); }
  }
  const waiting = jobs.filter((j) => !j.failed && !j.paused);
  if (waiting.length) { log('Retour sur le site : la fabrication des vidéos reprend.'); runQueue(); renderTasks(); }
}
document.addEventListener('visibilitychange', resumeIfWaiting);
window.addEventListener('pageshow', (e) => { if (e.persisted) resumeIfWaiting(); });

// En arrière-plan, le journal dit où en est le rendu à chaque aller-retour.
document.addEventListener('visibilitychange', () => {
  if (!rendering || !keepAlive.active) return;
  if (!document.hidden) keepAlive.resume();
  log(document.hidden ? 'Page en arrière-plan : le rendu continue.' : `De retour : ${ui.progressText.textContent || 'rendu en cours'}.`);
});

/**
 * Une vidéo terminée va directement dans la bibliothèque : enregistrée tout de
 * suite (même page en arrière-plan), puis signalée sans interrompre. Si la
 * bibliothèque refuse (plus de place), on montre la vidéo pour l'enregistrer.
 */
let newestId = null;
async function showResult(out, job = null) {
  let item = null, lastError = null;
  const thumb = out.thumb || await thumbFromVideo(out.blob);
  for (let i = 0; i < 3 && !item; i++) {
    try {
      item = await library.add({ blob: out.blob, thumb, title: job?.title || (scenario?.title || ui.request.value.split(/[.:]/)[0]).trim().slice(0, 80) || 'Vidéo SanctiMaps',
        seconds: out.seconds, aspect: job?.aspect || ui.aspect.value, codec: out.codec, ext: out.ext, scenario: job?.scenario || scenario, subs: job?.subs || null });
    } catch (e) { lastError = e; await new Promise((r) => setTimeout(r, 500)); }
  }
  if (!item) {
    log(`La vidéo n'a pas pu être rangée dans la bibliothèque (${lastError?.message}) : enregistrez-la maintenant.`);
    playItem({ id: null, blob: out.blob, ext: out.ext, title: 'Vidéo SanctiMaps', created: Date.now(), size: out.blob.size });
    return null;
  }
  newestId = item.id;
  log(`Vidéo rangée dans la bibliothèque : « ${item.title} ».`);
  await renderLibrary();
  revealNewest();
  return item;
}

/** Signale la dernière vidéo dans la bibliothèque, sans faire défiler la page. */
function revealNewest() {
  if (!newestId) return;
  if (document.hidden) { document.addEventListener('visibilitychange', revealNewest, { once: true }); return; }
  const li = ui.libList.querySelector(`[data-id="${newestId}"]`);
  li?.classList.add('is-flash');
  setTimeout(() => li?.classList.remove('is-flash'), 2500);
}

/** Lecteur et boutons d'une vidéo de la bibliothèque. */
function playItem(item) {
  const url = URL.createObjectURL(item.blob);
  const name = fileName(item);
  const file = new File([item.blob], name, { type: item.blob.type || 'video/mp4' });
  const shareable = !!navigator.canShare?.({ files: [file] });
  ui.result.innerHTML = `<h2></h2><video controls playsinline></video>
    <div class="actions">
      ${shareable ? '<button class="primary share">Enregistrer / partager</button>' : ''}
      <a class="dl" download="${name}"><button class="${shareable ? '' : 'primary'}">Télécharger (${(item.ext || 'mp4').toUpperCase()}, ${(item.blob.size / 1e6).toFixed(1)} Mo)</button></a>
    </div>
    <p class="hint">${shareable ? 'Sur iPhone : « Enregistrer / partager » puis « Enregistrer la vidéo » pour la mettre dans Photos.' : ''}</p>
    <div class="capcut"></div>`;
  ui.result.querySelector('h2').textContent = item.title || 'Vidéo';
  ui.result.querySelector('video').src = url;
  ui.result.querySelector('a.dl').href = url;
  ui.result.querySelector('.share')?.addEventListener('click', () => navigator.share({ files: [file], title: item.title || 'SanctiMaps' }).catch(() => {}));
  showCapcut(ui.result.querySelector('.capcut'), item);
  ui.result.hidden = false;
  ui.result.scrollIntoView({ behavior: 'smooth' });
}

/**
 * Le texte à coller dans CapCut (ou TikTok, Instagram) : la légende du post avec
 * ses hashtags, le texte de la voix off, et les sous-titres minutés (.srt).
 */
function capcutTexts(scn, subs = null) {
  const shots = scn?.shots || [];
  const said = shots.map((s) => (s.narration || '').trim()).filter(Boolean);
  const script = said.join('\n\n');
  const title = (scn?.title || 'SanctiMaps').replace(/\s+/g, ' ').trim();
  const hook = (shots[0]?.caption?.top && shots[0].caption.title) || (said[0] || '').split(/(?<=[.!?…])\s+/)[0] || title;
  const tag = (t) => '#' + t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’-]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1)).join('').replace(/[^\w]/g, '');
  const topic = title.replace(/^(saint|sainte|bienheureux|bienheureuse|vénérable|saint\(e\))\s+/i, '').replace(/^SanctiMaps\s*:\s*/i, '');
  const tags = [...new Set([tag(title), topic.length < 30 ? tag(topic) : null, '#Saints', '#Catholique', '#Foi', '#Histoire', '#SanctiMaps', '#PourToi'].filter((x) => x && x.length > 2))];
  const caption = `${hook}${/[.!?…]$/.test(hook) ? '' : ' 👀'}\n\n${title} : découvre son histoire et tous les saints sur la carte 👉 sanctimaps.fr\n\n${tags.join(' ')}`;
  // Les sous-titres : ceux affichés dans la vidéo, sinon le script réparti sur les scènes.
  let list = subs?.length ? subs : null;
  if (!list) { let t = 0; list = []; for (const s of shots) { if (s.narration) list.push({ text: s.narration, from: t, to: t + s.duration }); t += s.duration; } }
  const ts = (x) => { const ms = Math.round(x * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  const srt = list.map((c, i) => `${i + 1}\n${ts(c.from)} --> ${ts(Math.max(c.to, c.from + 0.3))}\n${c.text}\n`).join('\n');
  return { caption, script, srt };
}

function showCapcut(box, item) {
  if (!box) return;
  const { caption, script, srt } = capcutTexts(item.scenario, item.subs);
  if (!script && !caption) { box.hidden = true; return; }
  box.innerHTML = `<h3>📋 Texte pour CapCut</h3>
    <p class="hint">Touchez « Copier », puis collez dans CapCut (Texte → Ajouter du texte, ou la légende du post).</p>
    <label>Légende du post (avec hashtags)</label><textarea readonly rows="6" class="cc-caption"></textarea>
    <button class="cc-copy" data-k="caption">Copier la légende</button>
    <label>Texte de la voix off</label><textarea readonly rows="8" class="cc-script"></textarea>
    <button class="cc-copy" data-k="script">Copier le texte</button>
    <label>Sous-titres minutés (.srt — CapCut ordinateur : Texte → Importer)</label>
    <div class="actions"><button class="cc-copy" data-k="srt">Copier les sous-titres</button><a class="cc-srt" download><button>Télécharger le .srt</button></a></div>`;
  const texts = { caption, script, srt };
  box.querySelector('.cc-caption').value = caption;
  box.querySelector('.cc-script').value = script;
  const a = box.querySelector('.cc-srt');
  a.href = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip' }));
  a.download = fileName(item).replace(/\.[a-z0-9]+$/i, '') + '.srt';
  for (const b of box.querySelectorAll('.cc-copy')) b.addEventListener('click', async () => {
    const text = texts[b.dataset.k];
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    const old = b.textContent; b.textContent = '✅ Copié'; setTimeout(() => { b.textContent = old; }, 1500);
  });
}

/** Vignette tirée de la vidéo elle-même (enregistrements de l'onglet). */
async function thumbFromVideo(blob) {
  try {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; setTimeout(j, 5000); });
    v.currentTime = Math.min(2, (v.duration || 4) * 0.4);
    await new Promise((r) => { v.onseeked = r; setTimeout(r, 3000); });
    const c = document.createElement('canvas'); c.width = 360; c.height = Math.round(360 * (v.videoHeight || 9) / (v.videoWidth || 16));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    URL.revokeObjectURL(v.src);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  } catch { return null; }
}

const thumbs = new Map();
function thumbUrl(item) {
  if (!item.thumb) return '';
  if (!thumbs.has(item.id)) thumbs.set(item.id, URL.createObjectURL(item.thumb));
  return thumbs.get(item.id);
}

/** La bibliothèque : toutes les vidéos de l'appareil, des plus récentes aux plus anciennes. */
async function renderLibrary() {
  let items = [];
  try { items = await library.list(); } catch (e) { ui.libUsage.textContent = `Bibliothèque indisponible (${e.message}).`; return; }
  const { persisted, used, quota } = await library.usage();
  const total = items.reduce((a, it) => a + (it.size || 0), 0);
  ui.libUsage.textContent = items.length
    ? `${items.length} vidéo${items.length > 1 ? 's' : ''} · ${(total / 1e6).toFixed(0)} Mo sur cet appareil`
      + (quota ? ` (place disponible : ${((quota - (used || 0)) / 1e9).toFixed(1)} Go)` : '')
      + (persisted ? ' · conservation garantie' : '')
    : 'Aucune vidéo pour l’instant : chaque vidéo enregistrée viendra se ranger ici.';
  ui.libList.replaceChildren();
  const pending = new Set(pendingSaves());
  for (const item of items) {
    known.set(item.id, item);
    const li = document.createElement('li'); li.className = `lib-item${item.id === newestId ? ' is-new' : ''}`; li.dataset.id = item.id;
    const d = new Date(item.created);
    li.innerHTML = `<button class="lib-thumb" aria-label="Lire"><img alt=""><span class="lib-dur"></span></button>
      <div class="lib-info"><p class="lib-title"></p><p class="lib-meta"></p>
        <div class="lib-actions">
          <button class="mini" data-do="play">▶ Lire</button>
          <button class="mini primary" data-do="share">${IOS ? '📲 Enregistrer sur mon téléphone' : 'Enregistrer / partager'}</button>
          <button class="mini" data-do="rename">Renommer</button>
          ${item.scenario ? '<button class="mini" data-do="reuse">✏️ Modifier le scénario</button><button class="mini" data-do="regen">🔁 Regénérer</button>' : ''}
          <button class="mini del" data-do="delete">Supprimer</button>
        </div></div>`;
    const img = li.querySelector('img');
    if (item.thumb) img.src = thumbUrl(item); else img.remove();
    li.querySelector('.lib-thumb').classList.add(`is-${(item.aspect || '16:9').replace(':', 'x')}`);
    li.querySelector('.lib-dur').textContent = `${Math.round(item.seconds || 0)} s`;
    li.querySelector('.lib-title').textContent = item.title;
    if (item.id === newestId) li.querySelector('.lib-title').insertAdjacentHTML('afterbegin', '<span class="lib-new">Nouvelle</span> ');
    li.querySelector('.lib-title').insertAdjacentHTML('beforeend', ` <span class="lib-done">✓ Terminée</span>${pending.has(item.id) ? ' <span class="lib-pending">Pas encore sur le téléphone</span>' : ''}`);
    li.querySelector('.lib-meta').textContent = `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${item.aspect || ''} · ${((item.size || 0) / 1e6).toFixed(1)} Mo`;
    li.addEventListener('click', async (e) => {
      const what = e.target.closest('[data-do]')?.dataset.do || (e.target.closest('.lib-thumb') ? 'play' : null);
      if (!what) return;
      if (what === 'play') playItem(await library.get(item.id));
      if (what === 'share') saveToDevice(item.id);
      if (what === 'regen') {
        // Même scénario, nouvelle vidéo : elle rejoint la file d'attente.
        if (!keepAlive.active) keepAlive.start(`SanctiMaps — ${item.title.slice(0, 40)}`);
        const job = newJob(JSON.parse(JSON.stringify(item.scenario)), item.title);
        await library.saveJob(job);
        log(`« ${item.title} » : nouvelle vidéo ajoutée à la file.`);
        toast(`« ${item.title} » sera refabriquée en arrière-plan.`, [], 5000);
        renderTasks(); runQueue();
      }
      if (what === 'rename') {
        const title = prompt('Nouveau titre', item.title);
        if (title && title.trim()) { await library.rename(item.id, title.trim()); renderLibrary(); }
      }
      if (what === 'reuse') {
        scenario = JSON.parse(JSON.stringify(item.scenario));
        if (scenario.aspect && scenario.aspect !== ui.aspect.value) {
          ui.aspect.value = scenario.aspect;
          if (!busy && !rendering) { setBusy(true); try { await loadStage(); } finally { setBusy(false); } }
        }
        ui.board.classList.add('editing');
        if (scenario.request) ui.request.value = scenario.request;
        renderTimeline();
        log(`Scénario de « ${item.title} » repris : modifiez-le puis enregistrez une nouvelle vidéo.`);
        ui.timeline.scrollIntoView({ behavior: 'smooth' });
      }
      if (what === 'delete' && confirm(`Supprimer « ${item.title} » de la bibliothèque ?`)) {
        await library.remove(item.id);
        if (thumbs.has(item.id)) { URL.revokeObjectURL(thumbs.get(item.id)); thumbs.delete(item.id); }
        renderLibrary();
      }
    });
    ui.libList.append(li);
  }
}

/** « ▶ Prévisualiser » : le storyboard joué en direct sur la carte, titres compris. */
async function playOnly() {
  if (busy || rendering) return;
  if (!scenario?.shots?.length) await plan();
  if (!scenario?.shots?.length) return;
  setBusy(true);
  try {
    playingScn = scenario;
    if (stageAspect !== scenario.aspect) await loadStage(scenario.aspect);
    ui.wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await director.play(scenario);
  } catch (e) { log(`Échec : ${e.message}`); } finally { playingScn = null; ui.caption.hidden = true; setBusy(false); }
}

// --------------------------------------------------------------- commandes

/**
 * Une commande de pilotage : exécutée sur la carte, elle rend aussi les plans
 * équivalents, qu'on peut ajouter au scénario une fois l'essai réussi.
 * Les motifs vont du plus précis au plus général.
 */
async function command(text, { dry = false } = {}) {
  // À blanc (``dry``) : la commande est seulement traduite en plans, sans
  // toucher la carte — c'est ainsi que le réalisateur vérifie qu'une commande
  // existe vraiment avant de l'utiliser.
  const sm = dry ? DRY_STAGE : stage();
  const t = fold(text.replace('’', "'"));
  const clean = text.trim().replace(/[.!?]$/, '');
  let m;
  const done = (report, shots = []) => ({ report, shots });
  const run = async (shot) => done(dry ? planned() : await director.run({ params: {}, ...shot }), [shot]);

  const runAll = async (shots) => {
    if (dry) return done(planned(), shots);
    let last = null;
    for (const shot of shots) { last = await director.run({ params: {}, ...shot }); if (!last.ok) return done(last); }
    return done(last, shots);
  };
  const press = (label, extra = {}) => ({ action: 'press', params: { label, ...extra } });
  const pressAt = (selector, index, what) => ({ action: 'press', params: { selector, index, what } });
  const ordinal = (txt) => {
    const O = { premier: 0, premiere: 0, '1er': 0, '1re': 0, deuxieme: 1, second: 1, seconde: 1, troisieme: 2, quatrieme: 3,
      cinquieme: 4, sixieme: 5, septieme: 6, huitieme: 7, dernier: -1, derniere: -1 };
    const w = /\b(premier|premiere|1er|1re|deuxieme|second|seconde|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|dernier|derniere|\d+)(?:e|eme)?\b/.exec(txt);
    return w ? (w[1] in O ? O[w[1]] : parseInt(w[1], 10) - 1) : 0;
  };
  const NOTO = [['tres connus', 'Très connus'], ['moins connus', 'Moins connus'], ['peu connus', 'Peu connus'], ['inconnus', 'Inconnus']];
  const notoriety = () => NOTO.find(([k]) => t.includes(k))?.[1];

  // ------------------------------------------------ onglets, paramètres
  if (/\b(ouvre|affiche|montre|va dans) (le |les |l )?(menu|sommaire)\b/.test(t)) return run({ action: 'open_tab', params: { tab: 'menu' } });
  if (/\b(parametres|reglages)\b/.test(t) && !/\b(theme|langue|fond)\b/.test(t)) return run({ action: 'open_tab', params: { tab: 'settings' } });
  if (/\b(onglet )?(ajouter|proposer un saint|proposition)\b/.test(t) && /\b(ouvre|montre|affiche|onglet)\b/.test(t)) return run({ action: 'open_tab', params: { tab: 'add' } });
  if (/\b(ouvre|montre|affiche) (l onglet )?(le )?saint du jour\b/.test(t)) return run({ action: 'open_tab', params: { tab: 'daily' } });
  if (/\b(ouvre|montre|affiche) (l onglet |la )?recherche\b/.test(t)) return run({ action: 'open_tab', params: { tab: 'search' } });
  if ((m = /\btheme (sombre|clair|systeme|automatique)\b|\bmode (sombre|clair)\b/.exec(t))) {
    const v = { sombre: 'dark', clair: 'light', systeme: 'system', automatique: 'system' }[m[1] || m[2]];
    return run({ action: 'select_option', params: { field: 'theme', value: v, label: m[1] || m[2] } });
  }
  if ((m = /\b(?:langue|en) (francais|anglais|espagnol|italien|portugais|allemand|neerlandais|polonais|russe|arabe|chinois|latin|english)\b/.exec(t)) && /\b(langue|passe|mets|affiche)\b/.test(t)) {
    const code = { francais: 'fr', anglais: 'en', english: 'en', espagnol: 'es', italien: 'it', portugais: 'pt', allemand: 'de', neerlandais: 'nl', polonais: 'pl', russe: 'ru', arabe: 'ar', chinois: 'zh', latin: 'la' }[m[1]];
    return run({ action: 'select_option', params: { field: 'language', value: code, label: m[1] } });
  }
  if (/\bfond de carte\b/.test(t)) {
    const off = /\b(desactive|jamais|sans|coupe|enleve)\b/.test(t);
    return run({ action: 'select_option', params: { field: 'basemap', value: off ? 'off' : 'auto', label: off ? 'jamais' : 'au zoom rapproché' } });
  }
  if ((m = /\b(?:montre|va a|defile jusqu a|descends? jusqu a) (?:la |le |l )?(rappel quotidien|rappel|installation|ecran d accueil|compte|affichage)\b/.exec(t))) {
    const section = { 'rappel quotidien': '.reminder', rappel: '.reminder', installation: '.install', 'ecran d accueil': '.install', compte: '.account', affichage: '.settings' }[m[1]];
    const label = { '.reminder': 'Rappel quotidien', '.install': "Écran d'accueil", '.account': 'Compte', '.settings': 'Affichage' }[section];
    return runAll([{ action: 'open_tab', params: { tab: 'settings' } }, { action: 'scroll_panel', params: { target: 'panel', section, text: label } }]);
  }

  // -------------------------------------------------------------- jeux
  if (/\b(ouvre|montre|affiche) (les )?jeux\b|^jeux$/.test(t)) return run({ action: 'open_tab', params: { tab: 'jeux' } });
  if (/\b(lance|commence|joue|demarre)\b.*\bquiz\b|^quiz$/.test(t)) {
    const lvl = /niveau 3|ecrit/.test(t) ? 'Niveau 3' : /niveau 2|etendu/.test(t) ? 'Niveau 2' : 'Niveau 1';
    const shots = [{ action: 'open_tab', params: { tab: 'jeux' } }, press('Quiz des saints'), press(lvl)];
    if (notoriety()) shots.push(press(notoriety()));
    return runAll([...shots, press('Commencer')]);
  }
  if (/\b(lance|commence|joue|demarre)\b.*\bchaine\b/.test(t)) {
    const lvl = ['facile', 'moyen', 'complique', 'difficile', 'impossible'].find((k) => t.includes(k));
    const label = { facile: 'Facile', moyen: 'Moyen', complique: 'Compliqué', difficile: 'Difficile', impossible: 'Impossible' }[lvl];
    return runAll([{ action: 'open_tab', params: { tab: 'jeux' } }, press('Chaîne de saints'), ...(label ? [press(label)] : []), press('Commencer')]);
  }
  if (/\b(lance|commence|joue|demarre)\b.*\bqui est ce\b/.test(t)) {
    return runAll([{ action: 'open_tab', params: { tab: 'jeux' } }, press('Qui est-ce'), ...(notoriety() ? [press(notoriety())] : []), press('Commencer')]);
  }
  if (/\b(bonne reponse|reponds? juste|la bonne)\b/.test(t)) return run({ action: 'quiz_correct' });
  if (/\b(reponds?|reponse|choisis la reponse)\b/.test(t) && /\b(\d+|premiere|deuxieme|troisieme|quatrieme|derniere)\b/.test(t) && sm.q('.jeux__reponse')) {
    return run(pressAt('.jeux__reponse', ordinal(t), 'réponse'));
  }
  if ((m = /^(?:reponds|ecris|demande|indice)\s*:?\s+(.+)$/i.exec(clean)) || (m = /^est[- ]ce (?:un|une|que)?\s*(.+?)\s*\??$/i.exec(clean))) {
    return run({ action: 'type_field', params: { text: m[1], submit: true } });
  }
  if (/\bquestion suivante\b/.test(t)) return run(press('Question suivante'));
  if (/\b(affiche|montre|voir) la reponse\b/.test(t)) return run(press('Afficher la réponse'));
  if (/\b(avance|va|choisis|passe)\b.*\b(voisin|maillon|saint suivant)\b|\bavance vers\b/.test(t) && sm.q('.jeux__voisin')) {
    return run(pressAt('.jeux__voisin', ordinal(t), 'voisin'));
  }
  if (/\b(un indice|donne un indice)\b/.test(t)) return run(press('Un indice'));
  if (/\b(recule d un maillon|revenir d un maillon)\b/.test(t)) return run(press('Revenir d’un maillon'));
  if (/\babandonne\b/.test(t)) return run(press('Abandonner'));
  if (/\brejoue[rz]?\b/.test(t)) return run(press('Rejouer'));
  if (/\b(retour aux jeux)\b/.test(t)) return run(press('Jeux', { scope: '#panel' }));
  if (/\bpaliers\b/.test(t)) return run({ action: 'toggle', params: { what: 'paliers', open: true } });
  if (/\bidees d indices\b/.test(t)) return run({ action: 'toggle', params: { what: 'idees', open: true } });

  // --------------------------------------------- panneaux, bandeau, légende
  if (/\b(saint du jour )?(jour suivant|suivant)\b/.test(t) && sm.q('#panel.is-open .daily')) return run(pressAt('.daily__nav button', 1, 'jour suivant'));
  if (/\b(jour precedent|precedent)\b/.test(t) && sm.q('#panel.is-open .daily')) return run(pressAt('.daily__nav button', 0, 'jour précédent'));
  if (/\b(deplie|ouvre|montre)\b.*\b(bandeau|en tete|index)\b/.test(t)) return run({ action: 'toggle', params: { what: 'intro', open: true } });
  if (/\b(replie|ferme)\b.*\b(bandeau|en tete|index)\b/.test(t)) return run({ action: 'toggle', params: { what: 'intro', open: false } });
  if (/\b(deplie|ouvre|montre)\b.*\blegende\b/.test(t)) return run({ action: 'toggle', params: { what: 'legend', open: true } });
  if (/\b(replie|ferme|cache)\b.*\blegende\b/.test(t)) return run({ action: 'toggle', params: { what: 'legend', open: false } });
  if (/\bdefile|descends dans|remonte dans|fais defiler\b/.test(t) && !/\bfiche\b/.test(t)) {
    const to = /\b(haut|remonte)\b/.test(t) ? (/tout en haut/.test(t) ? 'top' : 'up') : (/tout en bas|jusqu en bas/.test(t) ? 'bottom' : 'down');
    return run({ action: 'scroll_panel', params: { target: 'auto', to } });
  }
  if (/\bvoir sur la carte\b/.test(t)) return run(press('Voir sur la carte'));
  if (/\bretour aux resultats\b/.test(t)) return run(press('Retour aux résultats'));
  if (/\bvoir la fiche\b/.test(t) && sm.q('#panel.is-open .jeux')) return run(press('Voir la fiche'));
  if ((m = /^(?:appuie sur|appuyer sur|presse|clique sur|touche)\s+(?:le bouton |la touche |l onglet )?(.+)$/i.exec(clean)) && !sm.visibleList().some((r) => fold(r.name).includes(fold(m[1])))) {
    return run(press(m[1].replace(/^[«"]\s*|\s*[»"]$/g, '')));
  }

  // Pauses et niveaux
  if ((m = /\bpause(?: de)?\s*(\d+(?:[.,]\d+)?)?/.exec(t))) {
    const seconds = m[1] ? parseFloat(m[1].replace(',', '.')) : null;
    if (!dry) await clock.wait((seconds || 2) * 1000);
    return done({ ok: true, toString: () => `✓ pause${seconds ? ` de ${seconds} s` : ''}` }, [{ action: 'hold', params: seconds ? { seconds } : {}, duration: seconds }]);
  }
  if (/\b(remonte|niveau (au )?dessus|recule d un niveau|un niveau plus haut|retour arriere|reviens en arriere)\b/.test(t)) return run({ action: 'level_up' });
  if (/\b(vue (du )?monde|planisphere|reviens? au monde|monde entier|^monde$)\b/.test(t)) return done(await sm.goWorld(), [{ action: 'back_to_world' }]);
  if (/\b(vue d ?ensemble|recadre|tout le pays|vue (du|de la|de l) pays|cadrage d origine)\b/.test(t)) return run({ action: 'fit_country', params: { country: sm.memory.country } });

  // Corpus
  if (/\bmiracles?\b/.test(t)) return run({ action: 'miracles_on' });
  if ((m = /\bapparitions? (?:en|au|aux|de|du|d) (.+)$/.exec(fold(clean))) && data.findCountry(m[1])) {
    const iso = data.findCountry(m[1]);
    const r1 = await sm.setCorpus('apparitions'); if (!r1.ok) return done(r1);
    return done(await sm.goCountry(iso), [{ action: 'apparitions_on' }, { action: 'open_country', params: { country: iso } }]);
  }
  if (/\b(mode apparitions?|passe (en|aux) apparitions?|^apparitions?$|montre les apparitions)\b/.test(t)) return run({ action: 'apparitions_on' });
  if (/\b(mode saints|reviens? aux saints|^saints$)\b/.test(t)) return run({ action: 'apparitions_off' });

  // Ce que montre la fiche
  if (/\blieux\b/.test(t) && !/\bsaints? nes?\b/.test(t)) return run({ action: 'show_lieux' });
  if (/\b(crois(e|es|er|ee|ees)?|voisins|contemporains|rencontr\w*)\b/.test(t)) return run({ action: 'show_croises' });
  if (/\b(ferme|referme)\b.*\bfiche\b/.test(t)) return done(await sm.closeProfile(), [{ action: 'close_profile' }]);
  if (/\b(ferme|referme)\b.*\bpanneau\b/.test(t)) return run({ action: 'close_panel' });
  if (/\b(croix|saint|repere) (la plus proche|le plus proche|au hasard|ici|du centre)\b|\bouvre une croix\b/.test(t)) {
    const r = await sm.openNearestMarker();
    return done(r, [{ action: 'open_saint', params: { query: sm.memory.saint } }]);
  }
  if (/\b(sa|la|cette) fiche\b|\blis la fiche\b|\bfais defiler\b/.test(t)) {
    const shots = [];
    if (!sm.snapshot().ficheOpen) {
      const r = sm.memory.saint ? await sm.openSaint(sm.memory.saint) : await sm.openNearestMarker();
      if (!r.ok) return done(r);
      shots.push({ action: 'open_saint', params: { query: sm.memory.saint } });
    }
    shots.push({ action: 'show_profile' });
    return done(await sm.showProfile(), shots);
  }

  // Une fiche de la liste affichée (saint du jour, recherche, « N saints ici »)
  const ORD = { premier: 0, premiere: 0, '1er': 0, '1re': 0, deuxieme: 1, second: 1, seconde: 1, troisieme: 2, quatrieme: 3,
    cinquieme: 4, sixieme: 5, septieme: 6, huitieme: 7, neuvieme: 8, dixieme: 9, dernier: -1, derniere: -1 };
  if ((m = /\bouvre (?:le |la )?(premier|premiere|1er|1re|deuxieme|second|seconde|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme|dixieme|dernier|derniere|\d+)(?:e|eme)?\b/.exec(t))
      && sm.visibleList().length) {
    const index = m[1] in ORD ? ORD[m[1]] : parseInt(m[1], 10) - 1;
    const r = await sm.openFromList({ index });
    return done(r, [{ action: 'open_list_item', params: { name: sm.memory.saint, index } }]);
  }
  if ((m = /^(?:ouvre|touche|choisis|clique sur)\s+(.+)$/i.exec(clean)) && sm.visibleList().some((row) => fold(row.name).includes(fold(m[1].replace(/^(saint|sainte)\s+/i, ''))))) {
    const r = await sm.openFromList({ name: m[1].replace(/^(saint|sainte)\s+/i, '') });
    return done(r, [{ action: 'open_list_item', params: { name: sm.memory.saint } }]);
  }

  // Siècles, dates, recherche
  if (/\bsiecle\b/.test(t)) {
    const c = parseCentury(text);
    const iso = data.countriesIn(text)[0] || sm.memory.country;
    if (c) return done(await sm.century(c, iso), [{ action: 'century_filter', params: { century: c, country: iso } }]);
  }
  if (/\bcalendrier|saint du jour|fetes?\b/.test(t)) {
    m = /\b(\d{1,2}(?:er)?\s+\w+)/.exec(t);
    const day = /demain/.test(t) ? 'demain' : /hier/.test(t) ? 'hier' : m ? m[1] : "aujourd'hui";
    return done(await sm.feastDay(day), [{ action: 'calendar', params: { day } }]);
  }
  if ((m = /\bsaints? nes? (?:a|en|au|aux|dans) (?:la |le |les |l )?(.+)$/i.exec(fold(clean)))) {
    const q = clean.slice(clean.length - m[1].length);
    return run({ action: 'search_list', params: { query: q } });
  }
  if ((m = /(?:cherche|trouve|recherche)\s+(.+)$/i.exec(clean))) {
    const r = await sm.searchSaint(m[1]);
    return done(r, [{ action: 'open_saint', params: { query: sm.memory.saint || m[1] } }]);
  }

  // Caméra
  const strong = /\b(beaucoup|fort|bien plus|encore plus)\b/.test(t) ? 3 : 2;
  if (/\bzoom(e|er)? arriere|dezoom|recule\b|plus loin/.test(t)) return run({ action: 'zoom_out', params: { factor: strong } });
  if ((m = /(?:zoome?r?\s+(?:sur|vers))\s+(?:la |le |les |l')?(.+)$/i.exec(clean))) {
    const target = m[1]; const cid = data.continentId(target); const iso = data.findCountry(target);
    if (cid) return done(await sm.goContinent(cid), [{ action: 'open_continent', params: { continent: cid } }]);
    if (iso && !(await sm.locatePlace(target))?.kind?.startsWith('ville')) return done(await sm.goCountry(iso), [{ action: 'open_country', params: { country: iso } }]);
    const r = await sm.goPlace(target);
    return done(r, [{ action: 'zoom_to_place', params: { place: r.data?.name || target, country: r.data?.iso } }]);
  }
  if (/\bzoom(e|er)?\b|rapproche|plus pres/.test(t)) return run({ action: 'zoom_in', params: { factor: strong } });
  if ((m = /\b(nord|sud|est|ouest)\b/.exec(t)) && /\b(va|vers|deplace|glisse|regarde|au|a l')\b/.test(t)) {
    const direction = { nord: 'north', sud: 'south', est: 'east', ouest: 'west' }[m[1]];
    return run({ action: 'pan', params: { direction, fraction: strong === 3 ? 0.5 : 0.3 } });
  }
  if ((m = /(?:va|aller|allons|direction|montre(?:-moi)? les saints|emmene[- ]moi|passe)\s+(?:en|au|aux|a|à|dans|vers|de|du|d'|des|par)?\s*(?:la |le |les |l')?(.+)$/i.exec(clean))) {
    const target = m[1];
    const cid = data.continentId(target);
    if (cid) return done(await sm.goContinent(cid), [{ action: 'open_continent', params: { continent: cid } }]);
    const iso = data.findCountry(target);
    if (iso) return done(await sm.goCountry(iso), [{ action: 'open_country', params: { country: iso } }]);
    const r = await sm.goPlace(target);
    return done(r, [{ action: 'zoom_to_place', params: { place: r.data?.name || target, country: r.data?.iso } }]);
  }
  // Un nom seul : continent, pays ou lieu.
  if (data.continentId(clean)) return done(await sm.goContinent(data.continentId(clean)), [{ action: 'open_continent', params: { continent: data.continentId(clean) } }]);
  if (data.findCountry(clean)) { const iso = data.findCountry(clean); return done(await sm.goCountry(iso), [{ action: 'open_country', params: { country: iso } }]); }
  return done({ ok: false, toString: () => `✗ commande non comprise : « ${text} ». Voir « Toutes les commandes ».` });
}

function stage() { return sm; }
function planned(data = {}) { return { ok: true, detail: '', data, toString: () => '✓ prévu' }; }
/** Une carte « à blanc » pour traduire les commandes sans les jouer. */
const DRY_STAGE = new Proxy({ memory: { saint: null, country: null, place: null }, q: () => ({}), visibleList: () => [{ name: '' }],
  locatePlace: async () => null }, {
  get: (o, k) => (k in o ? o[k] : async (arg) => planned(k === 'goPlace' ? { name: arg } : {})),
});
const dryCommand = (text) => command(text, { dry: true });

async function runCommand(text) {
  if (busy || rendering || !text.trim()) return;
  setBusy(true);
  ui.cmdResult.replaceChildren();
  try {
    const { report, shots } = await command(text);
    log(`> ${text}\n${report}`);
    const line = document.createElement('p'); line.className = `res ${report.ok ? 'ok' : 'bad'}`;
    line.textContent = String(report);
    ui.cmdResult.append(line);
    if (report.ok && shots.length) {
      const add = document.createElement('button'); add.className = 'primary';
      add.textContent = `＋ Ajouter au scénario${shots.length > 1 ? ` (${shots.length} plans)` : ''}`;
      add.addEventListener('click', () => { addShots(shots.map((sh) => ({ ...sh, params: { ...(sh.params || {}) } }))); add.disabled = true; add.textContent = '✓ Ajouté au scénario'; });
      ui.cmdResult.append(add);
    }
  } catch (e) { log(`> ${text}\n✗ ${e.message}`); ui.cmdResult.textContent = `✗ ${e.message}`; }
  finally { setBusy(false); if (demo.on) { demo.committed = demoState(); demo.last = demo.committed; } }
}

// ------------------------------------------------ démonstration à la main

/**
 * « Montrer à la main » : on agit soi-même sur la carte (toucher un pays,
 * zoomer, ouvrir une croix, basculer en apparitions…). Le studio observe la page,
 * attend que la carte se pose après chaque geste, et traduit ce qui a changé en
 * commandes — qu'on ajoute au scénario d'un toucher.
 */
const demo = { on: false, committed: null, pending: [], last: null, stable: 0, pointer: false, timer: null };

function demoState() {
  const s = sm.snapshot();
  const q = (sel) => sm.q(sel);
  const daily = q('#panel.is-open .daily') ? (q('.daily__date')?.textContent || '').trim() : null;
  const century = q('#panel.is-open .search .chip--century')?.textContent.replace('×', '').trim() || null;
  return {
    mode: s.mode, trail: s.trail.join('›'), continent: s.trail[1] || null, country: s.trail[2] || null,
    corpus: s.corpus, fiche: s.ficheOpen ? s.ficheName : null, transform: s.transform,
    lieux: !!q('.detail__lieux-btn.is-on'), croises: !!q('.detail__croises-btn.is-on'), daily, century,
    pending: s.pending,
  };
}

async function demoDiff(a, b) {
  const shots = [];
  if (a.corpus !== b.corpus) shots.push({ action: b.corpus === 'apparitions' ? 'apparitions_on' : b.corpus === 'miracles' ? 'miracles_on' : 'apparitions_off' });
  if (a.trail !== b.trail) {
    if (b.mode === 'world') shots.push({ action: 'back_to_world' });
    else if (b.mode === 'continent') shots.push({ action: a.mode === 'country' ? 'level_up' : 'open_continent', params: { continent: data.continentId(b.continent) } });
    else if (b.mode === 'country') shots.push({ action: 'open_country', params: { country: data.findCountry(b.country) } });
    sm.baseK = b.transform?.[0] || sm.baseK;
  }
  if (a.fiche !== b.fiche) {
    if (b.fiche) shots.push({ action: 'open_saint', params: { query: b.fiche } }, { action: 'show_profile' });
    else if (a.fiche) shots.push({ action: 'close_profile' });
  }
  if (b.lieux && !a.lieux) shots.push({ action: 'show_lieux' });
  if (b.croises && !a.croises) shots.push({ action: 'show_croises' });
  if (b.century && b.century !== a.century) {
    const n = parseInt(b.century, 10);
    if (n) shots.push({ action: 'century_filter', params: { century: n, country: data.findCountry(b.country || '') || null } });
  }
  if (b.daily && b.daily !== a.daily) {
    const m = /(\d{1,2})(?:er)?\s+(\p{L}+)/u.exec(b.daily);
    if (m) shots.push({ action: 'calendar', params: { day: `${m[1]} ${m[2]}` } });
  }
  // Un zoom ou un déplacement à la main, au même niveau et sans autre changement.
  if (!shots.length && a.mode === b.mode && b.mode !== 'world' && a.transform && b.transform) {
    const zoom = Math.abs(Math.log(b.transform[0] / a.transform[0]));
    const g = sm.geometry();
    const moved = Math.hypot(b.transform[1] - a.transform[1], b.transform[2] - a.transform[2]) / Math.max(g.width, g.height);
    if (zoom > 0.15 || moved > 0.08) {
      const v = sm.view(); const iso = data.findCountry(b.country || '') || null;
      const near = await sm.nearestPlace(v.x, v.y, iso);
      shots.push({ action: 'frame_view', params: { x: Math.round(v.x), y: Math.round(v.y), ratio: +v.ratio.toFixed(2), country: iso, near } });
    }
  }
  return shots;
}

async function demoTick() {
  if (!demo.on || busy || !sm) return;
  const now = demoState();
  const same = demo.last && JSON.stringify(now.transform) === JSON.stringify(demo.last.transform) && now.trail === demo.last.trail && now.fiche === demo.last.fiche;
  demo.stable = same && !now.pending && !demo.pointer ? demo.stable + 1 : 0;
  demo.last = now;
  if (demo.stable < 3) return;          // ≈ 0,75 s d'immobilité
  const shots = await demoDiff(demo.committed, now);
  demo.committed = now;
  if (!shots.length) return;
  for (const shot of shots) { shot.params ||= {}; demo.pending.push(shot); }
  renderDemo();
}

/**
 * Les gestes sur l'interface (onglets, boutons des jeux et des fiches, réglages,
 * saisies). Ce que la comparaison d'états reconnaît déjà — pays, fiche, corpus,
 * lieux, calendrier — n'est pas noté deux fois.
 */
function demoPush(shot) { shot.params ||= {}; demo.pending.push(shot); renderDemo(); }
function demoClick(target) {
  const el = target.closest?.('button, summary, a[href], [role=button], label.check, .chip');
  if (!el || el.closest('svg.map')) return;
  if (el.matches('.menu__item[data-tab]')) {
    const tab = el.dataset.tab;
    if (tab === 'map') return demoPush({ action: 'close_panel' });
    return demoPush({ action: 'open_tab', params: { tab } });
  }
  if (el.matches('.panel-toggle')) return demoPush({ action: 'open_tab', params: { tab: 'menu' } });
  if (el.matches('.panel__close')) return demoPush({ action: 'close_panel' });
  if (el.matches('.panel__back')) return demoPush({ action: 'open_tab', params: { tab: 'menu' } });
  // Déjà traduits par la comparaison d'états :
  if (el.matches('.result, .picker__item, .corpus__btn, .crumb, .fiche__close, .detail__lieux-btn, .detail__croises-btn, .daily__nav button, .zoom__btn')) return;
  if (el.matches('.jeux__reponse')) return demoPush({ action: 'press', params: { selector: '.jeux__reponse', index: [...sm.D.querySelectorAll('.jeux__reponse')].indexOf(el), what: 'réponse' } });
  if (el.matches('.jeux__voisin')) return demoPush({ action: 'press', params: { selector: '.jeux__voisin', index: [...sm.D.querySelectorAll('.jeux__voisin')].indexOf(el), what: 'voisin' } });
  if (el.tagName === 'SUMMARY') {
    const d = el.closest('details');
    const what = d?.matches('.intro__fold') ? 'intro' : d?.matches('.legend') ? 'legend' : d?.matches('.jeux__paliers') ? 'paliers' : d?.matches('.jeux__idees') ? 'idees' : null;
    if (what) return demoPush({ action: 'toggle', params: { what, open: !d.open } });
  }
  if (el.type === 'submit') return;              // noté par l'envoi du formulaire
  // Une carte (jeu, entrée de menu) se désigne par son titre, pas par tout son texte.
  const title = el.querySelector('.menu__name, .jeux__voisin-nom, .picker__name');
  const label = ((title || el).textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
  if (label && label.length <= 60) demoPush({ action: 'press', params: { label } });
}
function demoChange(target) {
  const box = target.closest?.('.settings label.field');
  if (box && target.tagName === 'SELECT') {
    const name = fold(box.querySelector('.field__label')?.textContent);
    const field = name.startsWith('langue') ? 'language' : name.startsWith('theme') ? 'theme' : name.startsWith('fond') ? 'basemap' : null;
    if (field) demoPush({ action: 'select_option', params: { field, value: target.value, label: target.selectedOptions[0]?.textContent } });
  } else if (target.matches?.('.search__input') && target.value.trim()) {
    demoPush({ action: 'search_list', params: { query: target.value.trim() } });
  }
}
function demoSubmit(form) {
  const input = form.querySelector?.('input[type=text], input:not([type])');
  if (input?.value.trim() && !form.matches('form.add')) demoPush({ action: 'type_field', params: { text: input.value.trim(), submit: true } });
}

function renderDemo() {
  ui.demoList.replaceChildren();
  const planner = new Planner(data, sm?.memory);
  demo.pending.forEach((shot, i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button class="mini">＋ Ajouter</button><button class="mini del" aria-label="Ignorer">✕</button>';
    li.querySelector('span').textContent = planner.describe(shot);
    const [add, drop] = li.querySelectorAll('button');
    add.addEventListener('click', () => { addShots([shot]); demo.pending.splice(i, 1); renderDemo(); });
    drop.addEventListener('click', () => { demo.pending.splice(i, 1); renderDemo(); });
    ui.demoList.append(li);
  });
  ui.demoAll.hidden = demo.pending.length < 2;
  ui.demoEmpty.hidden = demo.pending.length > 0 || !demo.on;
}

function toggleDemo(on = !demo.on) {
  demo.on = on;
  ui.demo.textContent = on ? '■ Arrêter la démonstration' : '✋ Montrer à la main';
  ui.demo.classList.toggle('primary', on);
  ui.wrap.classList.toggle('is-demo', on);
  if (on) {
    demo.committed = demoState(); demo.last = demo.committed; demo.stable = 0;
    const D = iframe.contentDocument;
    if (!D.__smDemo) {
      D.__smDemo = true;
      D.addEventListener('pointerdown', (e) => { if (e.isTrusted) demo.pointer = true; }, true);
      for (const type of ['pointerup', 'pointercancel']) D.addEventListener(type, (e) => { if (e.isTrusted) demo.pointer = false; }, true);
      D.addEventListener('click', (e) => { if (e.isTrusted && demo.on) demoClick(e.target); }, true);
      D.addEventListener('change', (e) => { if (e.isTrusted && demo.on) demoChange(e.target); }, true);
      D.addEventListener('submit', (e) => { if (e.isTrusted && demo.on) demoSubmit(e.target); }, true);
    }
    demo.timer = setInterval(() => demoTick().catch((e) => log(`Démonstration : ${e.message}`)), 250);
    // Sur un téléphone, la carte est au-dessus des commandes : on la ramène sous le doigt.
    ui.wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
    log('Démonstration : agissez sur la carte, chaque action reconnue apparaît dans la liste.');
  } else {
    clearInterval(demo.timer);
  }
  renderDemo();
}

// ----------------------------------------------------------------- état

clock.listeners.add(() => {
  if (!sm || !iframe?.contentDocument?.querySelector('#map-host')) return;
  if (performance.now() - (ui.state._t || 0) < 300) return;
  ui.state._t = performance.now();
  try {
    const s = sm.state();
    ui.state.textContent = `État : ${s.label}${s.trail.length ? ' · ' + s.trail.join(' › ') : ''}`;
    const mem = sm.memory;
    ui.memory.textContent = [mem.country && data.countryName(mem.country), mem.place, mem.saint, mem.mode !== 'saints' && mem.mode]
      .filter(Boolean).join(' · ');
  } catch { /* page en transition */ }
});

// --------------------------------------------------------------- départ

ui.plan.addEventListener('click', () => plan());
// « 🤖 Génération automatique » : storyboard puis vidéo en arrière-plan, sans autre question.
ui.auto.addEventListener('click', async () => {
  if (!keepAlive.active) keepAlive.start('SanctiMaps — génération automatique');
  if (await plan()) await exportVideo({ gesture: false });
  else if (!rendering) keepAlive.stop();
});
ui.shoot.addEventListener('click', () => exportVideo());
ui.edit.addEventListener('click', () => { ui.board.classList.toggle('editing'); renderTimeline(); });
ui.improve.addEventListener('click', improveScenario);
ui.addScene.addEventListener('click', async () => {
  const text = prompt('Scène à ajouter (une commande, ex. « Va à Rome », « Montre ses lieux », « Ouvre les jeux ») :');
  if (!text?.trim()) return;
  const shots = await sceneShots(text);
  if (shots) addShots(shots);
});
ui.captions.addEventListener('change', () => { if (scenario) { scenario.captions = ui.captions.checked; renderTimeline(); } });
ui.cursor.addEventListener('change', () => { if (scenario) { scenario.cursor = ui.cursor.checked; save(); } });
ui.capture.addEventListener('click', captureTab);
ui.capture.hidden = !canRecord();
ui.play.addEventListener('click', playOnly);
ui.stop.addEventListener('click', () => director?.stop());
ui.aspect.addEventListener('change', async () => {
  if (scenario) { scenario.aspect = ui.aspect.value; renderTimeline(); }
  // Pendant la fabrication d'une vidéo, la carte garde son format : seul le storyboard change.
  if (!busy && !rendering) { setBusy(true); try { await loadStage(); } finally { setBusy(false); } }
  save();
});
ui.style.addEventListener('change', () => { if (scenario && ui.style.value !== 'auto') { scenario.style = ui.style.value; renderTimeline(); } else save(); });
ui.demo.addEventListener('click', () => { if (sm && !rendering) toggleDemo(); });
ui.demoAll.addEventListener('click', () => { addShots(demo.pending.splice(0)); renderDemo(); });
ui.addPause.addEventListener('click', () => addShots([{ action: 'hold' }]));
ui.clear.addEventListener('click', () => { if (confirm('Vider le scénario ?')) { scenario = null; renderTimeline(); } });
ui.request.addEventListener('input', save);
ui.cmdGo.addEventListener('click', () => runCommand(ui.cmd.value));
ui.cmd.addEventListener('keydown', (e) => { if (e.key === 'Enter') runCommand(ui.cmd.value); });
for (const b of document.querySelectorAll('[data-example]')) b.addEventListener('click', () => { ui.request.value = b.dataset.example; save(); });
for (const b of document.querySelectorAll('[data-cmd]')) b.addEventListener('click', () => { ui.cmd.value = b.dataset.cmd; runCommand(b.dataset.cmd); });
if (params.get('demande')) ui.request.value = params.get('demande');
// Sur un téléphone tenu droit, l'enregistrement d'écran d'iOS filme en portrait :
// le format vertical remplit l'écran.
if (params.get('format') && LOGICAL[params.get('format')]) ui.aspect.value = params.get('format');
else if (!canRecord() && innerHeight > innerWidth) ui.aspect.value = '9:16';

ui.recHint.textContent = canRender()
  ? 'La vidéo est fabriquée image par image sur cet appareil (30 images/s, MP4). Vous pouvez changer d\'application ou verrouiller l\'écran ; un carillon sonne à la fin et la vidéo va d\'elle-même dans la bibliothèque. Votre musique continue (case cochée) ; décochée, le studio prend la main sur le son, ce qui garde le rendu actif plus sûrement en arrière-plan et affiche la progression sur l\'écran verrouillé. Chaque image est gardée au fur et à mesure : si le téléphone arrête la page, le rendu repart tout seul.'
  : 'Ce navigateur ne sait pas fabriquer de vidéo (iOS 16.4 ou plus récent requis) : le bouton passe en plein écran pour l\'enregistrement de l\'écran.';

restore();
refreshVoiceSetup();
renderLibrary();
// Une vidéo terminée pendant une absence (page rechargée) : le bouton pour la mettre sur le téléphone.
remindPendingSaves();
autoResume().then(() => {
  if (ui.resume.hidden && !resumedAutomatically) return;
  // Le rendu a été coupé : on montre ce que le journal disait juste avant.
  const tail = previousJournal.slice(-8);
  if (tail.length) {
    ui.resumeLog.textContent = tail.join('\n'); ui.resumeLog.hidden = false; ui.resumeLog.scrollTop = ui.resumeLog.scrollHeight;
    ui.log.textContent += '— Journal avant l\'interruption —\n' + previousJournal.slice(-30).join('\n') + '\n—\n';
  }
  log(`Rendu interrompu retrouvé (page ${performance.getEntriesByType?.('navigation')?.[0]?.type === 'reload' ? 'rechargée' : 'rouverte'} par Safari).`);
});
let markReady;
const stageReady = new Promise((r) => { markReady = r; });
(async () => {
  setBusy(true);
  try {
    await dataReady;
    renderTimeline();
    await loadStage();
    log('SanctiMaps est prêt.');
  } catch (e) {
    overlay(`Impossible de charger SanctiMaps : ${e.message}`);
    log(`Échec du chargement : ${e.message}`);
  } finally { setBusy(false); markReady(); }
})();

window.__studio = { get directed() { return directed; }, dryCommand, get renderer() { return activeRenderer; }, get sm() { return sm; }, get director() { return director; }, get scenario() { return scenario; }, plan, data, command };

// ------------------------------------------------------------ voix off
//
// Le studio ne parle pas à votre place : vous lisez, il enregistre. Le texte
// de chaque scène (sa narration, ou à défaut son titre) s'affiche au moment
// exact où la scène commence dans la vidéo ; le micro s'arrête à la fin. La
// voix est gardée pour ce storyboard et ajoutée au MP4 à l'export, la musique
// baissant quand vous parlez (son.js).

const voiceSignature = (scn) => (scn?.shots || []).map((s) => `${s.action}:${s.duration}`).join('|');
const P = (id) => document.getElementById(id);

function showVoiceState(text) { ui.voiceState.textContent = text; ui.voiceState.hidden = !text; }

function refreshVoiceState() {
  if (!voiceTake) return;
  const stale = voiceSignature(scenario) !== voiceTake.signature;
  showVoiceState(`🎙️ Voix off enregistrée (${voiceTake.seconds.toFixed(0)} s) : elle sera ajoutée à la vidéo.${stale ? ' ⚠️ Le storyboard a changé depuis : réenregistrez-la pour qu\'elle tombe juste.' : ''}`);
}

/** Les répliques : le texte de chaque scène, et quand il commence. */
function cues(scn) {
  let t = 0;
  return scn.shots.map((s) => {
    const cue = { from: t, to: t + s.duration, label: s.purpose || s.label || '',
      text: s.narration || (s.caption?.title ? `${s.caption.title}${s.caption.sub ? ' — ' + s.caption.sub : ''}` : '') };
    t += s.duration; return cue;
  });
}

async function recordVoice() {
  if (!scenario?.shots?.length) { await plan(); if (!scenario?.shots?.length) return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast("Ce navigateur ne permet pas d'enregistrer le micro.", [], 4000); return; }
  const box = P('prompter'), go = P('prompter-go'), keep = P('prompter-keep'), again = P('prompter-again'), audio = P('prompter-audio');
  const list = cues(scenario), length = total(scenario);
  let stream = null, rec = null, chunks = [], timer = null, take = null, t0 = 0;
  const show = (i, t) => {
    const c = list[i] || list.at(-1);
    P('prompter-scene').textContent = c ? `Scène ${i + 1} / ${list.length} · ${c.label}` : '';
    P('prompter-text').textContent = c?.text || '…';
    P('prompter-next').textContent = list[i + 1]?.text ? `Ensuite : ${list[i + 1].text}` : '';
    P('prompter-time').textContent = `${t.toFixed(1)} / ${length.toFixed(0)} s`;
    P('prompter-fill').style.width = `${Math.min(100, (t / length) * 100)}%`;
  };
  const reset = () => { go.hidden = false; go.textContent = '● Commencer'; keep.hidden = true; again.hidden = true; audio.hidden = true; show(0, 0); };
  const stopAll = () => { clearInterval(timer); timer = null; if (rec?.state === 'recording') rec.stop(); stream?.getTracks().forEach((t) => t.stop()); };
  const finish = () => new Promise((resolve) => {
    if (!rec || rec.state === 'inactive') { resolve(); return; }
    rec.onstop = () => resolve(); stopAll();
  });
  const start = async () => {
    go.disabled = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { go.disabled = false; toast(`Micro refusé (${e.message}).`, [], 4000); return; }
    for (const n of [3, 2, 1]) { P('prompter-text').textContent = `Prêt… ${n}`; await new Promise((r) => setTimeout(r, 700)); }
    chunks = [];
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start(250);
    t0 = performance.now();
    go.disabled = false; go.textContent = '■ Arrêter';
    timer = setInterval(async () => {
      const t = (performance.now() - t0) / 1000;
      const i = list.findIndex((c) => t < c.to);
      show(i < 0 ? list.length - 1 : i, Math.min(t, length));
      if (t >= length) await done();
    }, 100);
  };
  const done = async () => {
    if (!rec) return;
    await finish();
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    rec = null;
    take = { blob, seconds: Math.min(length, (performance.now() - t0) / 1000), signature: voiceSignature(scenario) };
    audio.src = URL.createObjectURL(blob); audio.hidden = false;
    P('prompter-text').textContent = 'Écoutez votre voix, puis gardez-la ou recommencez.';
    P('prompter-next').textContent = '';
    go.hidden = true; keep.hidden = false; again.hidden = false;
  };
  go.onclick = () => (rec ? done() : start());
  again.onclick = () => { take = null; reset(); };
  keep.onclick = () => { voiceTake = take; refreshVoiceState(); close(); log(`Voix off enregistrée (${take.seconds.toFixed(0)} s) : ajoutée à la prochaine vidéo exportée.`); };
  const close = () => { stopAll(); box.hidden = true; if (audio.src) URL.revokeObjectURL(audio.src); audio.removeAttribute('src'); };
  P('prompter-close').onclick = close;
  reset(); box.hidden = false;
}

ui.voice.addEventListener('click', recordVoice);


// ===================================================== notifications « vidéo terminée »
{
  const box = $('#notify-done'), hint = $('#notify-hint');
  const say = (text) => { hint.textContent = text; hint.hidden = !text; };
  const MSG = {
    install: 'Sur iPhone, les notifications ne marchent que si le studio est ajouté à l\'écran d\'accueil : Safari → Partager → « Sur l\'écran d\'accueil », puis ouvrez-le depuis son icône et cochez cette case.',
    unsupported: 'Ce navigateur ne permet pas les notifications.',
    denied: 'Les notifications sont refusées pour le studio. Réglages → Notifications → SanctiMaps Vidéo pour les autoriser.',
  };
  const refresh = () => { const st = notifyState(); box.checked = st.ok; say(st.ok ? 'Notification à la fin de chaque vidéo (studio en arrière-plan ou écran verrouillé pendant le rendu).' : notifyWanted() || st.reason === 'install' ? MSG[st.reason] || '' : ''); };
  box.addEventListener('change', async () => {
    if (!box.checked) { disableNotifications(); refresh(); return; }
    const st = await enableNotifications();
    box.checked = st.ok;
    say(st.ok ? '✅ Notifications activées : une notification de test vient d\'être envoyée.' : MSG[st.reason] || 'Autorisation non accordée.');
  });
  registerWorker().then(refresh, refresh);
  // Le studio ouvert depuis une notification : la vidéo annoncée s'affiche.
  const openFrom = async (href) => {
    const id = new URL(href, location.href).searchParams.get('video'); if (!id) return;
    const item = await library.get(id).catch(() => null);
    if (item?.blob || item?.data) playItem(item.blob ? item : { ...item, blob: new Blob([item.data], { type: item.type || 'video/mp4' }) });
    history.replaceState(null, '', location.pathname);
  };
  if (new URLSearchParams(location.search).has('video')) setTimeout(() => openFrom(location.href), 1500);
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'open-video') openFrom(e.data.url); });
}
