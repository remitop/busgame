# Bus Loop Fever

Jeu de puzzle de trafic et de tri par couleurs inspiré de *Bus Traffic Jam: Loop Fever* et *Bus Traffic Fever*, jouable directement dans un navigateur sur **PC** et **smartphone** (aucune installation, aucune dépendance externe).

## Fonctionnalités

- **Double mécanique fluide** : débloquez les bus du parking en suivant leur flèche de sortie et envoyez-les sur les quais d'embarquement pour récupérer les passagers de même couleur qui circulent en continu sur la boucle.
- **Difficulté progressive** : 12 niveaux conçus avec validation mathématique de solvabilité + **mode Infini (Niv. 13+)** généré procéduralement sans blocage circulaire.
- **Obstacles et bonus variés** :
  - Navettes (4 places), Bus (6 places) et Autocars (8 places)
  - Barrières de chantier en béton
  - Bus Mystère (`?`) révélés automatiquement dès que leur voie est dégagée
  - Bus Gelés (`❄`) dégelés après 2 départs de bus
  - Passagers VIP à couronne dorée offrant des pièces bonus
- **Accessibilité** : formes géométriques discrètes associées à chaque couleur pour une excellente lisibilité daltonien.
- **3 boosters stratégiques** : `+1 Quai`, `Mélanger` et `VIP` (hélice d'extraction aérienne).
- **Audio procédural Web Audio API** : klaxons cartoon, marimba en gamme pentatonique ascendante à l'embarquement, fanfares et musique d'ambiance douce désactivable.
- **Responsive PC & Mobile** : contrôle tactile et souris unifié, vitesse `1× / 2×`, raccourcis clavier (`R` rejouer, `S` vitesse, `M` son, `Échap` annuler).

## Lancer en local

```bash
python3 -m http.server 8080
```

Ouvrez ensuite `http://localhost:8080` dans votre navigateur.

## Déploiement rapide

Le projet est 100 % statique (HTML / CSS / ES Modules) : vous pouvez activer **GitHub Pages** directement sur la branche `main` pour y jouer depuis un smartphone ou le partager par lien.