# Agent vidéo SanctiMaps

**➜ Studio en ligne : https://sanctimaps-gif.github.io/Video-/**

Le studio s'utilise directement dans le navigateur : on décrit la vidéo, il prépare
le scénario, pilote la carte de [sanctimaps.fr](https://sanctimaps.fr/) en direct et la filme.

### Réalisateur IA

On écrit ce qu'on veut voir (« Crée une vidéo de 45 secondes sur saint Louis… ») puis
« ✨ Générer avec l'IA ». Le réalisateur (`studio/realisateur.js`) ne transforme pas la
phrase en commandes dans l'ordre : il

1. **comprend** la demande : sujet, saint (le plus documenté en cas d'homonymes), pays, villes,
   lieux voulus (fondations, mort, sépulture…), durée (sans durée demandée : choisie selon le type de vidéo — ~20–30 s pour le saint du jour,
   25–60 s pour un saint selon le nombre de ses lieux, plus courte si on dit « courte », plus longue
   si « détaillée » — jamais la même d'une vidéo à l'autre), format, ton, début et
   fin souhaités, et ce qui n'est pas faisable (musique, voix off, 3D) ;
2. **raisonne** (« Réflexion du réalisateur ») : où commencer, quels lieux comptent d'après les
   données de SanctiMaps (`lieux.json` : naissance, fondation, mort, sépulture…), quelle
   progression géographique (chronologique, comme une vie), quelles informations, quelle fin ;
3. écrit un **storyboard** : chaque scène a une fonction (introduction, localisation,
   présentation, lieux, conclusion), une action existante du metteur en scène, une transition,
   un titre à l'écran et un texte de narration tirés des seules données du site ;
4. **règle le rythme** : la durée totale tombe exactement sur la durée demandée ; les scènes
   facultatives partent d'abord, puis la caméra s'accélère, jamais la lecture des fiches ;
5. **vérifie et corrige** : commandes existantes, lieux et saints trouvés dans les données, ordre
   logique (une fiche lue est d'abord ouverte), introduction et conclusion, durées, temps morts,
   éléments demandés présents ; ce qui est impossible est dit clairement ;
6. propose **trois versions** (informative, dynamique, documentaire) et recommande la plus adaptée.

Les commandes viennent de l'analyseur du pilotage (joué « à blanc ») : le réalisateur n'utilise
que ce qui existe, avec « Appuie sur … » en secours. Avant le tournage, la répétition joue chaque
scène sur la vraie carte, retire les impossibles et recale le minutage sur les durées réelles.
**✨ Améliorer** reprend un storyboard (même retouché à la main) sans changer le sujet ;
**✏️ Modifier** ouvre l'édition (durée, ordre, remplacement d'une action par une commande en
français, ajout, suppression) ; **🤖 Génération automatique** génère puis lance la vidéo.
C'est un moteur de règles de réalisation qui tourne sur l'appareil, sans serveur ni modèle de
langage : il n'invente ni commande, ni lieu, ni fait.

**La voix off IA.** Chaque vidéo est racontée par une voix de conteur (ElevenLabs, par exemple
« Christian Page – Storyteller ») : case **Voix off IA sur chaque vidéo**, cochée par défaut. Le narrateur
(`studio/narrateur.js`) écrit le texte à partir des seules données du site (fiche, dates, lieux et leurs
anecdotes, patronages) : une **accroche** dès la première seconde (âge, énigme, flash-back, date, question…),
l'**histoire** scène après scène, puis une **fin** qui invite à aller sur SanctiMaps. Une graine différente à
chaque génération change l'accroche, les tournures, l'ordre du parcours et la conclusion, et évite les
accroches des dernières vidéos. La demande passe avant le hasard : ton (« mystérieuse », « épique »,
« émouvante »…), type d'accroche (« commence par une question »), texte exact (« La voix off dit : « … » »),
ou « sans voix off ». Le texte de chaque scène s'affiche dans le storyboard et se modifie (✎) ;
**🔊 Écouter la voix off** le fait lire avant le tournage ; **✨ Améliorer** le réécrit autrement.
Réglages (**🎙️ Réglages de la voix off IA**) : l'ID de la voix (« ⋮ → Copier l'ID de voix » sur ElevenLabs,
après l'avoir ajoutée à « Mes voix ») et une clé API ElevenLabs ; ils restent sur l'appareil et ne sont
envoyés qu'à ElevenLabs (`studio/voix.js`). Avant le tournage, chaque phrase est lue (avec ses voisines,
pour une intonation continue), les scènes s'allongent au besoin pour qu'elle ait le temps d'être dite, et
elle est posée dans le MP4 à l'instant exact où sa scène commence, la musique baissant sous la voix.
Sans réglage ou en cas d'erreur (clé refusée, crédits épuisés), la vidéo se fait sans voix off et le
journal dit pourquoi. Les vidéos sont **dynamiques par défaut** (le but : donner envie d'aller sur le site).

**Comprendre l'idée, capter en 3 secondes** (d'après le guide « Les 3 premières secondes »). Le réalisateur
dégage d'abord l'**idée générale** de la demande, au-delà des mots-clés : l'angle (courage, jeunesse, mort,
miracle, parcours, charité, protection, fondation, foi), le public, et la **question** posée (« Pourquoi saint
Martin a-t-il partagé son manteau ? », « une vidéo qui montre que… »). Il la montre dans « Réflexion du
réalisateur ». Tout le script s'aligne sur cette seule idée : l'accroche l'annonce, les phrases de la fiche et
les anecdotes sont choisies parce qu'elles y répondent, et la **réponse est gardée pour la fin** (« Et voici la
réponse… »). Un saint est reconnu où qu'il soit nommé dans la phrase. Règles du guide appliquées : première
phrase de moins de 10 mots qui ouvre une boucle, leviers variés (curiosité, contradiction, identification par
le patronage, histoire, chiffre, « reste jusqu'au dernier »), on **tutoie** (sauf « vouvoie »), parcours numéroté
quand c'est le sujet, fin qui relance ou boucle sur le début. À l'image : un **texte d'accroche de 3 à 8 mots**,
complémentaire de la voix, dès la première image en haut ; l'image bouge dans les 2 premières secondes ;
**sous-titres** de la voix off incrustés (case cochée par défaut) pour ceux qui regardent sans le son ; la
musique démarre tout de suite et passe sous la voix.

**Comprendre une demande qui ne nomme rien.** Quand ni saint, ni lieu, ni siècle n'est nommé, le
réalisateur interprète la demande avec les données du site au lieu de retomber sur « les saints de
France » : patronage (« patron des marins », « la sainte des malades », « le saint des animaux »), rôle
(roi, pape, martyr, missionnaire, ermite…), sainte, mort jeune, époque (Moyen Âge, premiers chrétiens,
saints récents), nationalité ou continent (« une sainte polonaise », « un saint africain » ; au pluriel,
« les saints italiens », c'est la visite du pays), prénom (« mon prénom c'est Bernadette »), ou mots rares
cherchés dans les fiches (« le saint au dragon »). Il choisit le saint qui répond le mieux (les plus connus
d'abord, avec un peu de hasard), en fait la question d'ouverture (« Sais-tu quel saint protège les
marins ? ») et explique son choix dans sa réflexion, avec d'autres possibilités. Sans aucun indice : un saint
différent à chaque fois, parmi les plus documentés, de préférence fêté ces jours-ci.

**Présenter une partie de l'application.** « Présente les jeux », « montre le saint du jour », « comment
s'abonner à la newsletter », « présente le quiz, la Bible et les réglages »… Le réalisateur reconnaît les
parties de SanctiMaps citées (saint du jour, Bible et messe, recherche, ajout d'une fiche, jeux — quiz,
chaîne de saints, « Qui est-ce ? » —, paramètres, lettre quotidienne), dans l'ordre de la demande, et les
montre pour de vrai (action « Partie : … ») : l'écran s'ouvre, un titre et une phrase de la voix disent à
quoi sert la partie, d'après les textes du site. Le saint du jour ouvre sa fiche ; la lettre est désignée
dans les paramètres. Mêlées à un saint (« présente saint Martin puis montre la Bible »), les parties
viennent après son histoire. Sans durée demandée, la vidéo dure environ 12 s par partie. « Présente
l'application », « présente le site », « fais une pub pour SanctiMaps », « montre tout ce que fait l'appli »
donnent la visite de l'application (saint du jour, recherche, jeux, lettre). « Les apparitions » et « les
miracles » montrent leur carte puis une fiche célèbre (Lourdes, Fátima, La Salette… ; Lanciano, Ferrare…).

**Anecdotes sourcées.** `tools/anecdotes.py` rassemble des anecdotes sur les saints, à partir des
sources validées : **Wikipédia en français** pour le texte (seules les phrases appuyées sur une référence,
dont le saint est le sujet, tirées des parties qui racontent sa vie, sa légende ou son culte ; lien permanent
vers la version lue, licence CC BY-SA) et **Nominis** (Église de France) pour la confirmation (son texte n'est
pas recopié : une anecdote que sa notice corrobore est marquée « confirmée par Nominis ») et le **Vatican**
(biographies officielles en français des saints canonisés, `--vatican` : quelques phrases courtes citées avec
leur lien, et la confirmation des anecdotes de Wikipédia qu'elles corroborent). Les légendes sont
gardées mais toujours dites comme telles (« Selon la tradition… »). Le résultat (`studio/data/anecdotes/`, un
fichier par lettre) est chargé à la demande par le narrateur : l'anecdote passe dans la fiche ou l'accroche,
et sa source est citée sous le storyboard. Lecture lente et identifiée ; reprise automatique après coupure :
`python3 tools/anecdotes.py --site <dossier du dépôt sanctimaps>`.

**Le son.** La case **Musique d'ambiance** ajoute au MP4 une musique douce composée sur l'appareil
(accords tenus, notes de cloche, écho ; `studio/son.js`), à la durée exacte de la vidéo, avec entrée et
sortie en fondu : rien n'est téléchargé, aucun droit d'auteur. **🎙️ Enregistrer la voix off** ouvre un
prompteur : le texte de chaque scène s'affiche au moment exact où elle commence dans la vidéo, pendant
que le micro enregistre ; la voix est gardée pour ce storyboard et ajoutée au MP4 à l'export, la musique
baissant quand on parle. Le son est encodé en AAC (Opus si le navigateur n'a pas d'AAC) ; un navigateur
sans AudioEncoder donne une vidéo muette, et le journal le dit. Le réalisateur coche la musique et
rappelle la voix off quand la demande en parle.

**Messages et démonstration.** « Affiche le message : « Découvrez SanctiMaps » » met ce texte à l'écran
(à la fin s'il est demandé en fin de vidéo, sinon après l'introduction), même titres décochés.
« Montre les fonctionnalités du site » devient une démonstration avec les vraies commandes : recherche,
saint du jour, apparitions, jeux.

**Souris à l'écran** (case cochée par défaut) : avant chaque geste — toucher un pays, un bouton,
une fiche, un réglage, zoomer, faire glisser la carte — une flèche de souris va jusqu'à la cible
d'un mouvement naturel (départ et arrêt en douceur, léger arc), puis clique avec une onde ; elle
reste enfoncée pendant un glisser. Elle est dessinée dans la vidéo et visible dans l'aperçu.

**Vidéos en arrière-plan** : « 🎬 Exporter » ajoute la vidéo à une file d'attente ; les vidéos
se fabriquent l'une après l'autre (en attente → préparation des scènes → génération → assemblage
→ finalisation) pendant qu'on continue d'utiliser le studio. L'état est rangé sur l'appareil et
reprend après un rechargement ; un message discret annonce la fin, avec « Ouvrir » et
« Enregistrer sur mon téléphone » (feuille de partage d'iOS : aucune page web ne peut enregistrer
dans Photos sans ce geste). Il n'y a pas de serveur : la vidéo est calculée par le téléphone.

* **Bibliothèque** : chaque vidéo terminée est rangée sur l'appareil (IndexedDB), avec sa
  vignette, son titre, sa date, sa durée, son format et son scénario : lire, enregistrer dans
  Photos / partager, télécharger, renommer, reprendre le scénario, supprimer. Rien ne quitte
  l'appareil. Safari efface les données d'un site après 7 jours d'utilisation sans l'ouvrir,
  sauf s'il est ajouté à l'écran d'accueil.
* **Scénario modifiable** : durée, ordre (↑ ↓) et suppression (✕) de chaque plan ; chaque
  commande testée dans « Piloter la carte » peut être ajoutée au scénario. Le scénario est
  conservé sur l'appareil.
* **« Montrer à la main »** : on agit soi-même sur la carte (toucher un continent ou un pays,
  zoomer, déplacer, ouvrir une croix, fermer une fiche, basculer en apparitions…) ; le studio
  reconnaît chaque action une fois la carte posée et la propose comme commande à ajouter.
  Un zoom ou un déplacement fait à la main devient un « cadrage » exact, rejoué tel quel.
* **Commandes** (« Toutes les commandes » dans le studio) : continents, pays, villes, points
  cardinaux, zoom avant/fort/arrière, vue du pays, remonter d'un niveau, monde ; recherche d'un
  saint, croix la plus proche, saint choisi dans la liste affichée (« Ouvre le premier saint de la
  liste », « Ouvre Remi de Reims »), lecture de la fiche, lieux marqués, saints croisés ; siècles
  (avec pays), saints nés à…, fêtes (aujourd'hui, demain, une date) ; apparitions (dans un
  pays), miracles, saints ; pauses ;
  **jeux** (quiz à trois niveaux et quatre degrés de notoriété, bonne réponse ou réponse n°,
  question suivante ; chaîne de saints et ses voisins, indice, abandon ; « Qui est-ce ? » et ses
  indices ; paliers) ; **paramètres** (thème, langue, fond de carte, rappel quotidien, écran
  d'accueil, compte), menu, onglet « Ajouter », saint du jour suivant/précédent, défilement des
  panneaux, bandeau et légende ; et tout autre bouton du site par « Appuie sur … ».
  Les boutons qui feraient sortir de la vidéo (téléchargement, autorisation du téléphone,
  installation, compte, envoi d'une proposition) ne sont jamais pressés. Chaque chargement de
  la carte repart des réglages par défaut du site.
* **Fond de carte détaillé fiable** : les tuiles OpenStreetMap (qui apparaissent en fondu sur le site)
  sont filmées à pleine opacité à chaque image — plus de carte uniforme ni de flashs ; une image noire
  (mémoire de Safari vidée) est refaite ou remplacée par la précédente ; l'accéléré garde toutes les
  images (pas d'à-coups). Les noms de lieux anglais des données sont dits en français.
* **🔔 Notification « vidéo terminée »** (case dans « Tournage ») : service worker `sw.js`, autorisation
  demandée au toucher ; sur iPhone, studio ajouté à l'écran d'accueil (iOS 16.4+). La toucher rouvre
  la vidéo. Le rendu se fait sur l'appareil : studio en arrière-plan ou écran verrouillé, pas fermé.
* **Sous-titres continus** : du début à la fin, toujours un texte à l'écran (le dernier morceau reste
  jusqu'au suivant) ; même sans voix off, le script s'affiche en sous-titres.
* **📋 Texte pour CapCut** : sous la vidéo terminée (et depuis la bibliothèque), la légende du post
  avec hashtags, le texte de la voix off et les sous-titres minutés (.srt), chacun avec « Copier ».
* **Nombre de scènes adapté à la durée** : plus la vidéo est longue, plus il y a d'arrêts (jusqu'à
  9 lieux de vie, plusieurs villes d'un pays, 2 ou 3 saints du jour, apparitions ou miracles, un
  second saint du pays, ses contemporains).
* **Jamais plus de 2 s sur le même plan** : pendant le rendu, une caméra virtuelle surveille
  l'image ; si la carte et l'interface restent quasi identiques 1,5 s, elle coupe vers un autre
  cadrage (gros plan, plan large, décalage haut/bas, transition de 0,2 s), et chaque plan avance
  lentement (+5 % en 2 s). Le curseur suit le cadrage ; titres et sous-titres restent fixes.
* **« Enregistrer la vidéo (MP4) »** — iPhone, iPad et ordinateur : la vidéo est fabriquée
  image par image sur l'appareil (30 images/s exactes, 1080p, H.264), puis proposée au
  téléchargement ou, sur iPhone, à « Enregistrer la vidéo » dans Photos. Le rendu prend
  quelques minutes. **Le rendu continue en arrière-plan** : une piste audio quasi silencieuse,
  lancée par le toucher, garde la page éveillée (par défaut elle se mélange à la musique du
  téléphone sans la couper — Audio Session « ambient » ; case « Ne pas couper ma musique ») quand on change d'application ou qu'on
  verrouille l'écran ; la progression s'affiche sur l'écran verrouillé et un carillon sonne à la
  fin. Le rendu ne dépend plus de l'affichage (horloge pas à pas, sans requestAnimationFrame),
  et les attentes réseau ne produisent pas d'images immobiles. **Rien n'est perdu si le
  téléphone suspend ou ferme la page** : chaque image est rangée aussitôt sur l'appareil
  (JPEG dans IndexedDB, avec l'avancement) ; une page mise en pause repart d'elle-même au
  retour, et une page fermée propose « Reprendre le rendu » — l'agent rejoue le scénario sans
  filmer jusqu'à l'image où il s'était arrêté, puis continue. Le rendu est noté dès le toucher (même fermé pendant la préparation, il est
  proposé à la reprise), et le journal des dernières secondes avant l'interruption est gardé et
  affiché. **La reprise est automatique** : après une panne en cours de rendu, ou quand Safari
  recharge la page, le rendu repart seul de la dernière image rangée (la fenêtre « Rendu
  interrompu » n'apparaît que s'il casse plusieurs fois au même endroit). Pour tenir dans la
  mémoire d'un iPhone, chaque image de la carte est écrite directement depuis la page, sans copie
  du DOM, avec une feuille de style partagée (SVG ~5× plus léger), et les toiles sont réutilisées. Le MP4 est assemblé à la fin à
  partir de ces images (quelques secondes), au retour dans Safari si iOS refuse l'encodeur en
  arrière-plan, puis rangé dans la bibliothèque. Nécessite iOS 16.4+ ou un navigateur récent
  (WebCodecs).
* **« Filmer l'onglet en direct »** (ordinateur, Chrome/Edge) : capture en temps réel de
  la carte, plus rapide mais dépendante de la fluidité de la machine.

Le studio charge à chaque fois la version actuelle de SanctiMaps (code et données servis par
sanctimaps.fr) : rien n'est copié ni figé. La version affichée sous le titre change à chaque mise à jour (les modules sont rechargés
d'office). Paramètres d'adresse : `?format=9:16`,
`?demande=…` (texte de la demande), `?src=…` (autre instance du site).

Pour des vidéos à cadence parfaite (rendu image par image, 30 i/s exacts, jusqu'en 4K),
utilisez l'agent en ligne de commande décrit ci-dessous.

---

## Agent en ligne de commande

Un agent réalisateur spécialisé **exclusivement** dans [SanctiMaps](https://sanctimaps.fr/) :
on lui décrit une vidéo en français, il construit le scénario, navigue dans la carte en
vérifiant chaque étape, filme image par image et exporte un MP4 H.264.

```bash
python -m sanctimaps_agent video "Fais une vidéo de 45 secondes qui commence avec une vue du monde, \
descend progressivement vers la France, puis Paris, affiche la fiche du saint sélectionné et revient \
progressivement à une vue de la France."
```

## Installation

```bash
pip install -r requirements.txt
playwright install chromium        # FFmpeg est fourni par imageio-ffmpeg (libx264)
export ANTHROPIC_API_KEY=…         # facultatif : vision de secours + planification par Claude
```

## Utilisation

| Commande | Rôle |
|---|---|
| `python -m sanctimaps_agent video "<demande>"` | **Mode réalisateur** : scénario → répétition → tournage → contrôle → export |
| `python -m sanctimaps_agent plan "<demande>"` | Affiche le scénario minuté, sans tourner |
| `python -m sanctimaps_agent do "Va en France." "Zoome sur Paris."` | Enchaîne des commandes |
| `python -m sanctimaps_agent shell` | Conversation (mémoire de session, retouches de la dernière vidéo) |

Options : `--style cinematic|documentary|fast|slow|educational`, `video --format 16:9|9:16|1:1`,
`video --resolution 720p|1080p|4k`, `--headed` (voir le navigateur), `--no-ai`, `--url` (autre
instance du site, par ex. une copie locale), `-v` (journal détaillé).

Commandes reconnues en conversation : « Ouvre SanctiMaps. », « Va en France. », « Zoome sur Paris. »,
« Montre les saints de France. », « Cherche saint Louis. », « Ouvre sa fiche. », « Fais un zoom
arrière. », « Maintenant zoome davantage », « Montre-moi les saints du XIIe siècle. », « Ouvre le
calendrier. », « Montre les saints fêtés aujourd'hui. », « Passe en mode apparitions. »,
« Commence / Arrête l'enregistrement. », « Fais une vidéo de 30 secondes… », « Fais-la plus lente. »,
« Fais une version verticale. », « Recommence uniquement la dernière séquence. », « Refais la vidéo
avec des mouvements plus fluides. », « État », « Aide ».

## Ce que l'agent sait de SanctiMaps

`sanctimaps_agent/adapter/knowledge.py` (profil `SANCTIMAPS_ADAPTER`) décrit la **structure** du
site, jamais son contenu :

* une carte SVG à trois niveaux — monde → continent → pays — dont la scène porte
  `translate(x y) scale(k)` ; le zoom libre (molette) n'existe qu'au continent et au pays ;
* la projection Mercator du site (`projection.py`, portage de `src/js/map/projection.js`) ;
* les repères (`[data-cluster]`), la liste « N saints ici », la fiche dans la moitié basse
  (`#fiche`), le panneau latéral (recherche à jetons pays/siècle/date, saint du jour), la bascule
  Saints / Apparitions / Miracles, le fil d'Ariane.

Les **données** (pays, continents, villes, fiches) sont lues à chaque session dans les fichiers que
le site publie lui-même (`data/generated/…`) : c'est la source de vérité. Elles servent à choisir
et à vérifier ; ce qui est filmé passe toujours par l'interface du site.

Ordre de priorité pour agir : DOM / accessibilité → sélecteurs connus → coordonnées calculées
(projection + transformation de la scène) → vision IA (Claude, si une clé est fournie).

## Comment la vidéo est fabriquée

* **Rendu image exacte.** L'agent remplace `requestAnimationFrame` et `performance.now` de la page
  par une horloge qu'il fait avancer lui-même : chaque image de la vidéo correspond à 1/30 s de
  temps de la page, quelle que soit la vitesse de la machine. Pas d'images perdues, pas de saccades.
* **Transitions au ralenti.** Les changements de niveau sont les animations du site (720 ms) ; le
  style choisit sur combien de secondes de vidéo elles sont échantillonnées (3,2 s en cinématique).
* **Mouvements libres** : molette répartie sur des dizaines d'images (courbe douce en échelle
  logarithmique), glisser de souris en un seul geste. Jamais « clic-clic-clic ».
* **Synchronisation réelle** (`sync.py`) : `wait_until_map_stable`, `wait_until_panel_open`,
  `wait_until_search_results`, `wait_until_animation_finished`, `wait_until_page_ready` interrogent
  la page ; aucun `sleep` aveugle.
* **Vérification systématique** : après chaque action, l'état est relu (fil d'Ariane, nom de la
  fiche, jeton de siècle, date du calendrier…). Échec → autre méthode → vision → abandon borné.
* **Répétition hors caméra** avant le tournage : les choix ouverts (« une fiche intéressante »,
  « plusieurs zones ») sont fixés et vérifiés ; un plan impossible est retiré avant de filmer.
* **Temps morts** : les images d'attente identiques sont supprimées ; les pauses voulues restent.
* **Contrôle qualité** (`quality.py`) : écrans de chargement, images vides, sauts brusques,
  mouvements figés, fiche filmée incomplète, actions non vérifiées, durées excessives. Les
  séquences fautives — et elles seules — sont retournées.
* **Formats** : 16:9, 9:16, 1:1 ; la fenêtre du navigateur prend directement les proportions du
  format (la carte est mise en page en portrait, pas recadrée). 720p, 1080p, ou 4K rendu nativement
  (facteur d'échelle 2). Export H.264, 30 i/s, `+faststart`, avec un manifeste JSON par séquence.

## Exactitude

* L'agent n'affiche et ne rapporte que ce que le site montre : fiche lue dans le DOM, dates
  « vers … » signalées comme approximatives.
* Un lieu que le site ne connaît pas comme ville (une contrée comme « Quercy ») est montré à
  l'échelle d'une région et signalé « approximatif » : pas plus de précision que le site.
* Le filtre par siècle est celui de la recherche du site (jeton « 12e siècle ») : il filtre la
  liste, pas les croix de la carte — l'agent le dit tel quel.

## Architecture

```
sanctimaps_agent/
  agent.py            SanctiMapsVideoAgent — façade, commandes en français
  nlu.py              compréhension des commandes
  planner.py          ScenarioPlanner — demande → scénario minuté (règles, ou Claude vérifié)
  scenario.py         Shot, Scenario
  director.py         DIRECTOR MODE — répétition, tournage, reprises, export
  executor.py         plan → méthodes successives vérifiées
  adapter/
    knowledge.py      SANCTIMAPS_ADAPTER : sélecteurs, concepts, lecture du DOM
    sanctimaps.py     SanctiMapsAdapter : pays, lieux, recherche, fiches, siècles, calendrier
    map_controller.py MapController : zoom, déplacement, transitions, stabilisation
    apparitions.py    ApparitionsController
    site_data.py      données publiées par le site (géographie, villes, fiches)
    state.py          détection d'état (LOADING … UNKNOWN)
  browser.py          Chromium + horloge virtuelle
  stage.py            avance du temps et prise d'images
  sync.py             attentes sur état réel
  recorder.py         images par séquence, temps morts, export FFmpeg
  quality.py          contrôle qualité
  vision.py           secours visuel (Claude) et mesures d'image
  session.py          mémoire de session
```

## Tests

```bash
pytest                                                       # tests unitaires, sans navigateur
SANCTIMAPS_TEST_URL=https://sanctimaps.fr/ pytest tests/test_integration.py
```

Le dépôt du site peut servir de banc d'essai hors ligne :
`git clone https://github.com/sanctimaps-gif/sanctimaps && cd sanctimaps && npm start`, puis
`--url http://127.0.0.1:8080/`.
