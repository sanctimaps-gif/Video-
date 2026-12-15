// Mode réalisateur dans le navigateur : répétition (vérification hors champ),
// puis tournage en direct, plan par plan, minuté.
import { Report } from './sanctimaps.js';
import { STYLES, scaled } from './planner.js';

export class Director {
  constructor(sm, data, hooks = {}) { this.sm = sm; this.data = data; this.hooks = hooks; this.stopped = false; this.debt = 0; }

  async resolve(shot) {
    const p = shot.params;
    if (p.query === '@interesting' && !p.resolved) p.resolved = await this.data.interesting(p.country || this.sm.memory.country, p.place);
    if (String(p.place || '').startsWith('@tour:') && !p.resolvedPlace) {
      const iso = p.country || this.sm.memory.country;
      const tour = iso ? await this.data.tour(iso) : [];
      p.resolvedPlace = tour[+p.place.split(':')[1]];
    }
  }

  async attempt(name, methods) {
    let last = null;
    for (const m of methods) {
      try { last = await m(); } catch (e) { if (e?.renderFailure) throw e; last = new Report(name, false, e.message); }
      if (last?.ok) return last;
    }
    return last || new Report(name, false, 'aucune méthode');
  }

  async run(shot) {
    await this.resolve(shot);
    const sm = this.sm, p = shot.params;
    switch (shot.action) {
      case 'establish_world': return this.attempt('monde', [() => sm.goWorld(), () => sm.goWorld()]);
      case 'back_to_world': return this.attempt('monde', [() => sm.goWorld()]);
      case 'open_continent': return this.attempt('continent', [() => sm.goContinent(p.continent), async () => { await sm.goWorld(); return sm.goContinent(p.continent); }]);
      case 'open_country': return this.attempt('pays', [() => sm.goCountry(p.country), async () => { await sm.goWorld(); return sm.goCountry(p.country); }]);
      case 'zoom_to_place': case 'pan_to_place': {
        const place = p.resolvedPlace || p.place;
        if (!place || place.startsWith('@')) return new Report('lieu', false, 'aucun lieu à montrer');
        return this.attempt('lieu', [() => sm.goPlace(place, p.country, p.ratio, shot.action === 'pan_to_place'), () => sm.goPlace(place, null, p.ratio)]);
      }
      case 'zoom_in': case 'zoom_out': {
        const f = shot.action === 'zoom_in' ? (p.factor || 2) : 1 / (p.factor || 2);
        if (sm.snapshot().mode === 'world') return new Report('zoom', f < 1, f < 1 ? 'déjà au plus loin' : 'au niveau monde, on descend par un continent');
        const r = await sm.wheelZoom(f);
        if (f < 1 && !r.ok && sm.snapshot().mode === 'country') {
          await sm.transition(() => sm.D.querySelectorAll('.trail .crumb')[1].click());
          return new Report('zoom', true, 'remontée au continent');
        }
        return new Report('zoom', r.ok, `×${r.achieved.toFixed(2)} ${r.note || ''}`);
      }
      case 'fit_country': return this.attempt('pays', [async () => {
        await sm.closeProfile();
        const iso = p.country || sm.memory.country;
        if (iso && sm.snapshot().trail[2] !== this.data.countryName(iso)) return sm.goCountry(iso);
        await sm.fit();
        return new Report('pays', true, 'vue du pays');
      }]);
      case 'open_saint': {
        const q = p.resolved || p.query;
        if (!q || q.startsWith('@')) return this.attempt('fiche', [() => sm.openNearestMarker()]);
        return this.attempt('fiche', [() => sm.openSaint(q), () => sm.searchSaint(q.split(' ')[0])]);
      }
      // Lecture de la fiche : le retard pris par les scènes précédentes est rattrapé ici.
      case 'show_profile': return sm.showProfile(Math.max(1, (shot.duration - this.debt / 1000) * 0.8));
      case 'close_profile': return sm.closeProfile();
      case 'century_filter': return this.attempt('siècle', [() => sm.century(p.century, p.country), () => sm.century(p.century)]);
      case 'calendar': return sm.feastDay(p.day);
      case 'apparitions_on': return sm.setCorpus('apparitions');
      case 'apparitions_off': return sm.setCorpus('saints');
      case 'open_apparition': return sm.openApparition(p.name, p.scope || 'apparitions');
      case 'pan': {
        const r = await sm.pan(p.direction || 'east', p.fraction || 0.3);
        return new Report('déplacement', r.ok, r.ok ? '' : 'borné par le site');
      }
      case 'open_list_item': return this.attempt('fiche', [() => sm.openFromList({ name: p.name, index: p.index }), () => (p.name ? sm.openSaint(p.name) : sm.openFromList({ index: p.index }))]);
      case 'open_tab': await sm.openTab(p.tab); return new Report('onglet', true, p.tab);
      case 'show_section': return sm.showSection(p.section);
      case 'press': return sm.press(p);
      case 'select_option': return sm.selectOption(p.field, p.value);
      case 'type_field': return sm.typeField(p.text, p.submit !== false);
      case 'scroll_panel': return sm.scrollPanel(p);
      case 'toggle': return sm.toggle(p.what, p.open);
      case 'quiz_correct': return sm.quizCorrect();
      case 'level_up': return sm.levelUp();
      case 'miracles_on': return sm.setCorpus('miracles');
      case 'show_lieux': return sm.ficheButton('lieux');
      case 'show_croises': return sm.ficheButton('croises');
      case 'open_marker': return this.attempt('fiche', [() => sm.openNearestMarker()]);
      case 'search_list': return sm.searchList(p.query);
      case 'close_panel': await sm.closePanel(); return new Report('panneau', true, 'fermé');
      case 'frame_view': return sm.frameView(p);
      case 'hold': return new Report('pause', true);
      default: return new Report(shot.action, false, 'action inconnue');
    }
  }

  /** Combien d'étapes de caméra un plan demande, d'après l'endroit où l'on est. */
  etapes(shot) {
    const snap = this.sm.snapshot(); const p = shot.params || {};
    const iso = p.country || this.sm.memory.country;
    const cont = iso ? this.data.countryById?.get(iso)?.continent : p.continent;
    const versPays = () => {
      if (snap.mode === 'world') return 2;
      if (snap.mode === 'continent') return this.sm.memory.continent === cont ? 1 : 3;
      if (this.sm.memory.country === iso) return 0;
      return this.sm.memory.continent === cont ? 2 : 3;
    };
    switch (shot.action) {
      case 'open_continent': return snap.mode === 'world' ? 1 : 2;
      case 'open_country': return Math.max(1, versPays());
      case 'zoom_to_place': case 'pan_to_place': case 'frame_view': return versPays() + 1;
      case 'establish_world': case 'back_to_world': case 'fit_country': case 'level_up':
      case 'zoom_in': case 'zoom_out': case 'pan': return 1;
      default: return 0;
    }
  }

  /** Le style d'un plan de mouvement : ses transitions étirées sur la durée du plan. */
  styleFor(shot, base) {
    const n = this.etapes(shot);
    if (!n || !shot.duration) return base;
    // Huit dixièmes du plan en mouvement, deux pour se poser ; ni éclair, ni langueur.
    const parEtape = Math.min(4.5, Math.max(1.1, (shot.duration * 0.8) / n));
    return parEtape > base.transition * 1.05 || parEtape < base.transition * 0.95
      ? scaled(base, base.transition / parEtape) : base;
  }

  /** Joue le scénario. ``rehearsal`` : vérifie sans se soucier du minutage. */
  async play(scenario, { rehearsal = false } = {}) {
    this.stopped = false;
    this.sm.style = scaled(STYLES[scenario.style] || STYLES.documentary, scenario.speed || 1);
    // La souris à l'écran fait partie du scénario (répétition comprise : elle prend du temps).
    this.sm.useCursor = scenario.cursor !== false;
    const reports = {};
    // Retard accumulé (ms) : une action plus longue que prévu est rattrapée
    // sur les attentes suivantes, pour que la vidéo garde sa durée.
    this.debt = 0;
    const base = this.sm.style;
    for (const shot of scenario.shots) {
      if (this.stopped) break;
      this.hooks.onShot?.(shot, rehearsal);
      // Le mouvement remplit la scène : chaque étape du trajet (monde → continent
      // → pays → lieu) dure sa part du temps de la scène, au lieu d'un temps
      // fixe suivi d'une image figée. Une caméra pressée puis immobile, c'est ce
      // qui donnait à la vidéo ses à-coups.
      this.sm.style = rehearsal ? base : this.styleFor(shot, base);
      const t0 = this.sm.clock.now();
      let rep;
      // Une panne du rendu (et non du plan) arrête la prise : elle reprendra à la dernière image rangée.
      try { rep = await this.run(shot); } catch (e) { if (e?.renderFailure) throw e; rep = new Report(shot.action, false, e.message); }
      reports[shot.id] = rep;
      if (!rehearsal) {
        const left = shot.duration * 1000 - (this.sm.clock.now() - t0) - this.debt;
        if (left > 0) { await this.sm.clock.wait(left); this.debt = 0; } else this.debt = -left;
      }
      this.hooks.onReport?.(shot, rep, rehearsal, (this.sm.clock.now() - t0) / 1000);
    }
    this.sm.style = base;
    return reports;
  }
  stop() { this.stopped = true; }
}
