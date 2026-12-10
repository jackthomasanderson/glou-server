# Configurer les alertes de fenêtre de dégustation

## TL;DR
Saisissez la **fenêtre de dégustation** d'un vin (première et dernière année où il est bon à boire) : Glou affiche sa maturité sur sa carte et vous prévient quand il entre dans sa fenêtre de dégustation. L'**apogée** est le meilleur moment *dans* cette fenêtre de dégustation.

## Prérequis
- Avoir un vin de catégorie **Vin** ou **Bulles** dans votre cave.
- La fenêtre de dégustation ne s'applique qu'à ces deux catégories : un spiritueux ou un cigare n'affiche aucune maturité.

## Action

### 1. Saisir la fenêtre de dégustation

1. Ouvrez la fiche d'un vin (**Modifier**) ou ajoutez-en un.
2. Dans **Fenêtre de dégustation**, renseignez **Début** (première année de la fenêtre de dégustation), ex : `2027`, et **Fin** (dernière année), ex : `2035`.
3. Choisissez si besoin la **Courbe de consommation** : elle dit comment la maturité évolue dans la fenêtre de dégustation.
4. Enregistrez. La maturité est calculée immédiatement.

> [!TIP]
> Une seule des deux années suffit : si seule la fin est renseignée, le calcul utilise la même année comme début.

### 2. Lire la maturité : quatre paliers, deux provenances

Glou emploie les mêmes quatre mots, dans le même ordre, pour la maturité **calculée selon vos dates** et pour la maturité **ressentie selon votre dégustation** :

| Palier | Selon vos dates (fenêtre de dégustation) | Selon votre dégustation |
| :--- | :--- | :--- |
| **Trop jeune** | Avant la fenêtre de dégustation | Choix « Trop jeune » |
| **À boire** | Dans la fenêtre de dégustation, courbe sous 90 % | Choix « À boire » (anciennement « À point ») |
| **À l'apogée** | Dans la fenêtre de dégustation, courbe d'au moins 90 % | Choix « À l'apogée » |
| **Passé** | Après la fenêtre de dégustation | Choix « Passé » |

Un vin sans fenêtre de dégustation est **Fenêtre non définie** et n'a pas de palier.

- **Sur la carte**, le palier est toujours celui calculé selon vos dates, avec son icône ; un lecteur d'écran lit « À boire, selon vos dates ».
- **Dans la fiche du vin**, le palier calculé est écrit avec sa provenance (« À boire · selon vos dates ») ; chaque dégustation montre le sien (« Passé · selon votre dégustation »). Quand les deux diffèrent, les deux restent affichés.
- Une courbe **Plateau** est à 100 % sur toute la fenêtre de dégustation : le vin est « À l'apogée » du début à la fin.

### 3. Trier par urgence de dégustation

Dans les filtres, le tri **Urgence de dégustation** (selon vos dates) range les vins : **Passé**, puis **À l'apogée**, puis **À boire**, puis **Trop jeune**, puis ceux dont la fenêtre de dégustation n'est pas définie. Une dégustation ne change pas cet ordre.

### 4. Suspendre ou réactiver une alerte

Dans la cloche de notifications, cliquez sur l'icône cloche à droite de la ligne du vin, ou ouvrez le vin et utilisez **Suspendre l'alerte** sous sa fenêtre de dégustation.

- L'alerte disparaît de la cloche.
- Sur la carte, la fenêtre de dégustation reste affichée, grisée, sans palier.
- Pour réactiver, ouvrez le vin et cliquez sur **Réactiver l'alerte**.

> [!CAUTION]
> Suspendre une alerte ne modifie pas la fenêtre de dégustation enregistrée.

### 5. Notifications

Les maturités sont recalculées une fois par jour, à 10 h dans le fuseau horaire de l'instance (`TZ`, voir [Configuration](./02-Configuration.md)), pour qu'une plage silencieuse nocturne n'avale pas la notification. Quand des vins **entrent dans leur fenêtre de dégustation**, chaque membre reçoit **une seule** notification pour la journée (email, Gotify, selon ses préférences, catégorie **Fenêtre de dégustation ouverte**) : « … entre dans sa fenêtre de dégustation » s'il n'y en a qu'un, sinon un récapitulatif des dix premiers avec un lien vers les alertes. La maturité changeant par année civile, la plupart des vins entrent dans leur fenêtre de dégustation le 1er janvier.

Il n'y a **pas de seconde alerte** quand le vin arrive « À l'apogée » plus tard dans sa fenêtre de dégustation. Aucune notification n'est envoyée pour un vin ajouté, ou dont la fenêtre de dégustation est modifiée, alors qu'il y est déjà : il apparaît directement dans la liste et dans la cloche.

### 6. Plan de consommation et tableau de bord

Le plan de consommation (au titre de la fenêtre de dégustation) et le compteur **Urgence de dégustation** des analyses ne retiennent que les vins **À l'apogée** ou **Passé**. Un vin seulement « À boire » n'y figure pas.

## Le "Pare-feu" (Troubleshooting)

| Erreur / Comportement | Résolution |
| :--- | :--- |
| **Les champs de la fenêtre de dégustation n'apparaissent pas** | Ils ne sont disponibles que pour les catégories **Vin** et **Bulles**. Vérifiez la catégorie choisie. |
| **Le palier n'apparaît pas après l'enregistrement** | Il est calculé par le serveur à l'enregistrement. Rafraîchissez la page si la carte ne se met pas à jour. |
| **Un vin dans sa fenêtre de dégustation n'est pas « À l'apogée »** | Attendu : il faut que sa courbe atteigne 90 % cette année. Choisissez une autre courbe de consommation si celle-ci ne lui convient pas. |
| **Le palier est incorrect** | Le calcul se base sur l'année courante du serveur. Si le serveur est dans un fuseau horaire différent, l'année de référence peut différer d'une unité en début ou en fin d'année. |
