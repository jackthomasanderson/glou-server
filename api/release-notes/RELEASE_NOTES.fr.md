# Notes de version de Glou

Ce que change chaque version, écrit pour les administrateurs et affiché dans la fenêtre « Quoi de neuf ? » après une mise
à jour (FEAT-115). `CHANGELOG.md` reste la référence technique. Chaque changement visible des utilisateurs ajoute une ligne
ici et la même dans `RELEASE_NOTES.en.md`, sous « À venir », dans la rubrique qui convient : Points d'attention, Sécurité,
Nouveautés, Améliorations, Corrections, Retiré. Les points d'attention disent seulement ce qu'il reste à faire ou à savoir
après la mise à jour, jamais ce qu'il faut faire avant. Une ligne de texte simple par note, sans Markdown. La publication
d'une version range les notes à venir sous le nouveau titre `## vYYYY.MM[.PATCH]`.

## À venir

## v2026.12.5

### Corrections
- Compléter une fiche depuis Vivino ou un lien ne propose plus que les champs du formulaire de la catégorie (les cépages proposés pour des bulles étaient perdus), ne prend plus le nom d'une boutique pour celui du vin, ne propose plus un autre producteur dont le nom contient celui saisi, et lit « Évolution » au lieu de « Sans bois » ; le formulaire de modification affiche de nouveau les valeurs reçues d'une source.

## v2026.12.4

### Corrections
- Compléter depuis Vivino retrouve beaucoup plus de vins, et ne propose plus un autre vin du même domaine, comme son second vin, à la place du vin saisi.

## v2026.12.3

### Corrections
- Compléter depuis Vivino fonctionne de nouveau pour un vin sans millésime, qui finissait jusqu'ici toujours par « Vivino a changé ses pages ».

## v2026.12.2

### Corrections
- Compléter depuis Vivino retrouve de nouveau les vins depuis que Vivino a changé ses pages, y compris ceux qui ne sont plus en vente, et le formulaire d'ajout distingue désormais « Aucune fiche Vivino ne correspond pour l'instant » de « Vivino ne répond pas pour l'instant ».

## v2026.12.1

### Nouveautés
- Importer un fichier depuis les pages Bouteilles, Cigares et Caves quand elles sont vides, et depuis l'en-tête des pages Bouteilles et Cigares quand elles ont déjà des bouteilles ou des cigares : l'aperçu montre chaque colonne du fichier avec ce qu'elle remplit, et vous pouvez choisir ce que contient chacune, par exemple une colonne « Cuvée perso » pour le nom.
- Dégustations : sélectionnez plusieurs dégustations du journal, sur plusieurs pages et recherches, et supprimez-les d'un coup après une seule confirmation. Le stock ne change pas.
- Le formulaire d'ajout retient la dernière cave choisie sur cet appareil, une pour les bouteilles et une pour les cigares, et la propose au prochain ajout ; la cave de la page d'où vous ajoutez reste prioritaire.
- Tout sélectionner dans le mode sélection des Bouteilles, des Cigares et du journal des dégustations : la page entière, puis tous les éléments qui correspondent aux filtres, sans plus de limite de 500 ; une grande action groupée montre son avancement et peut reprendre le reste si elle s'interrompt.
- Journal d'audit : la suppression d'une dégustation y est notée, avec le membre, le vin et la date de dégustation, et une suppression groupée y tient en une seule entrée avec le nombre de dégustations supprimées.
- Compléter une fiche depuis Vivino ou depuis l'adresse d'une page : sur la fiche d'un vin et dans le formulaire d'ajout, un écran de revue montre champ par champ ce qui changerait, et seules les cases cochées sont écrites, avec la mention « selon Vivino » ; la note, le prix vu et le goût selon Vivino sont gardés à part, hors de la valeur de la cave. Chaque source s'active dans Administration → Configuration système, éteinte par défaut.

### Améliorations
- Maturité : les mêmes quatre mots partout, « Trop jeune », « À boire », « À l'apogée » et « Passé », selon vos dates sur les cartes et selon votre dégustation dans le journal (« À point » devient « À boire ») ; un vin est « À l'apogée » à partir de 90 % de sa courbe, et le plan de consommation comme le compteur d'urgence de dégustation ne retiennent plus que les vins à l'apogée ou passés, leurs chiffres peuvent donc baisser.
- Bouteilles, Cigares et chaque catégorie : « Ajouter » rejoint l'en-tête de la page, en dernier à droite après « Comptage » et « Importer un fichier » ; sur téléphone, boutons, onglets, menus, interrupteurs et cases à cocher des pages principales offrent au moins 44 px sous le doigt, et le Profil ne défile plus de côté.

### Corrections
- Le profil aromatique d'un vin ou de bulles se voit et se corrige maintenant dans le formulaire, sous « Afficher plus », avec une limite de 500 caractères ; il n'apparaissait que pour un spiritueux.
- Bouteilles, Cigares et Collections : retirer les derniers éléments de la dernière page affiche désormais la nouvelle dernière page, au lieu d'une page vide.

## v2026.12.0

### Points d'attention
- Avec la sécurité STARTTLS, les e-mails ne partent plus quand le serveur de messagerie ne passe pas en chiffré. Si les e-mails se sont arrêtés après la mise à jour et que votre relais n'a pas STARTTLS, choisissez « Sans chiffrement (relais local de confiance) » dans Administration → Configuration système → E-mail, puis testez la connexion.

### Sécurité
- Avec STARTTLS, la connexion au serveur de messagerie doit désormais être chiffrée : le mot de passe SMTP ne peut plus circuler en clair. Un troisième choix, « Sans chiffrement (relais local de confiance) », sert pour un relais sur votre propre réseau.
- Les codes de double authentification erronés saisis pour désactiver la double authentification, générer des codes de secours, faire confiance à un appareil ou confirmer une action d'administration comptent désormais dans le même blocage après 5 essais qu'à la connexion.

### Améliorations
- Les noms de catégorie sont les mêmes sur toutes les pages : la liste de souhaits et la répartition des catégories des Analyses reprennent les mots de l'app, et la catégorie cigare s'appelle simplement « Cigare ».
- Profil : une phrase dit quels réglages s'enregistrent d'eux-mêmes ; les boutons des champs texte disent ce qu'ils enregistrent, restent grisés tant que rien n'a changé, et quitter la page avec une modification non enregistrée demande d'abord. Chaque enregistrement se confirme par le même message.
- Profil → Sessions actives : la localisation est indiquée comme approximative, chaque session montre quand elle s'est connectée, et un seul bouton déconnecte toutes les autres sessions.
- Liste de souhaits : un prix observé inférieur ou égal au plafond d'un souhait est désormais signalé dans la liste, et n'envoie plus de message sur le prix que vous venez de saisir. La catégorie d'alerte « Opportunités tarifaires » disparaît des réglages de notification.
- L'ancien libellé de collection en texte libre d'un vin, qu'aucun écran n'affichait plus, devient de vraies collections : de nouvelles collections portant ces libellés peuvent apparaître. La colonne Collection de l'export et de l'import CSV liste désormais les collections du vin.

### Corrections
- Import de fichier : les exports CellarTracker et Vivino s'importent tels quels, les vins sans millésime (NV, SA) sont acceptés, les erreurs nomment le vin et la colonne dans votre langue, et l'aperçu ne compte que ce qui sera ajouté.
- Noter une bouteille juste après « J'en bois une » enregistre la dégustation sur cette bouteille, et ne propose plus d'en retirer une deuxième du stock.
- Quand le serveur reçoit trop de requêtes, l'app le dit et indique combien de temps attendre, au lieu de « Impossible de joindre le serveur », et le guide de démarrage ne se rouvre plus pour cette raison.
- Hors ligne : un conflit de synchronisation tient sur un écran de téléphone, montre la valeur actuelle du serveur et peut toujours recevoir une réponse, même avec une autre fenêtre ouverte. Le contrôle du stock dit quand il a besoin du réseau.
- Sur téléphone : le formulaire d'ajout laisse l'écran à ses champs, toutes les actions de la liste de souhaits sont accessibles, les onglets signalent ceux qui sont masqués, et les boutons sont plus faciles à toucher.
- Une sauvegarde en échec se résume à un bandeau compact que l'on peut masquer, et l'Administration explique ce qui s'est passé et quoi faire.
- Guide de démarrage : « Voir ma cave » ouvre votre cave, et la dernière étape montre ce que contient vraiment votre instance.
- Les libellés ne sont plus coupés dans la barre latérale, les onglets d'administration sont sur une ligne, le plan de cave utilise la largeur de la page, et une photo suggérée doit correspondre au nom ou au producteur du vin.
- Les valeurs invalides du formulaire de bouteille (prix négatif, degré au-dessus de 100 %, noms trop longs) sont signalées sur leur champ, et l'export CSV français écrit les catégories en français.
- Toutes les fenêtres de confirmation se présentent et se comportent de la même façon, et une fenêtre ou un tiroir ouvert au clavier reçoit toujours le focus.
- Analyses : au zoom le plus proche de la carte du monde, les régions écartées ne chevauchent plus le repère d'une région voisine.
- Dans le tiroir d'un vin, « Pleine » sur une bouteille tout juste ouverte ne paraît plus déjà choisi : l'appuyer remet la bouteille avec les autres.
- Corbeille : chaque ligne dit combien elle compte, une seule bouteille comprise, et de quelle ligne il s'agit (cave et prix) ; mettre à la corbeille une ligne de plusieurs dit comment n'en retirer qu'une partie.
- Analyses : la valorisation globale affiche « Prix non renseigné » au lieu de 0 € quand aucune bouteille n'a de prix, et combien n'en ont pas quand il en manque.
- Scan : une bouteille ajoutée par scan garde désormais la photo de l'étiquette comme photo, sauf si vous décochez « Utiliser cette photo pour la fiche ».
- Les noms de cave sont enregistrés sans espaces avant ou après, et un nom fait seulement d'espaces est refusé.
- Réduire la grille d'une cave alors que des bouteilles ou des cigares sont placés dans les rangées ou colonnes retirées est refusé, avec les cases à vider d'abord ; ils disparaissaient du plan.
- L'objectif de consommation du mois compte chaque cigare fumé dans une boîte, comme les Analyses ; il ne comptait une boîte qu'une fois vide, et pour un seul.
- Le journal d'audit enregistre les valeurs réellement écrites sur une bouteille ou une boîte, y compris ce que la modification a effacé (une boîte refermée : son nombre et sa date d'ouverture). Les erreurs sur des cigares en modification groupée ou en inventaire parlent désormais de cigares.
- La date d'achat proposée pour de nouvelles bouteilles est le jour du serveur : des bouteilles achetées ensemble vers minuit ne sont plus réparties sur deux lignes.
- Annuler après la mise à la corbeille d'un vin apparaît désormais en haut à droite comme tous les autres Annuler, attend tant que la souris ou le clavier est dessus, et chaque vin mis à la corbeille garde le sien.
- L'échec d'un changement d'avatar, ou des collections d'un vin, est désormais signalé même après avoir quitté la page ; copier le mot de passe temporaire d'un membre fonctionne en HTTP simple.
- Les lecteurs d'écran atteignent désormais une info-bulle ouverte dans une fenêtre ou un tiroir.
- Taper juste après avoir fermé une fenêtre ou un tiroir ne perd plus les premières touches.
- Les nombres décimaux prennent la virgule en français : stock liquide, notes moyennes, humidité et températures de l'humidor, températures de service et tailles des sauvegardes.
- Après avoir confirmé quitter une page aux modifications non enregistrées, Précédent et Suivant ne s'arrêtent plus sur une étape qui ne fait rien ; la déconnexion depuis l'écran verrouillé demande d'abord, et Plus > Administration quand on y est déjà ne demande rien.
- Un fichier qui n'est pas une image, ou une photo incomplète ou abîmée, est désormais refusé avec un message clair quand il est ajouté à un vin, comme photo de profil ou pour un scan d'étiquette, au lieu de s'afficher comme une photo cassée.
- Une modification faite hors ligne, arrivée au serveur alors que le réseau coupait, ne s'affiche plus comme un faux conflit quand elle est renvoyée : elle est reconnue et appliquée une seule fois.

## v2026.11.4

### Points d'attention
- Les liens invités sans date d'expiration, ou qui ouvrent toutes les caves pour plus de 30 jours, expirent désormais 30 jours après cette mise à jour. Créez un nouveau lien limité aux bonnes caves ou collections pour un invité qui en a encore besoin.
- Si l'app web est jointe directement, sans proxy inverse devant elle, mettez TRUSTED_PROXY_HOPS=0 dans .env et redémarrez. Si votre fichier compose remplace la commande du service web, retirez ce remplacement.
- Analyses → Ajoutés, Supprimés et Restaurés comptent désormais les bouteilles et cigares à partir des nouveaux mouvements de stock et repartent de cette mise à jour.

### Sécurité
- Les alertes de sécurité (connexion d'un nouvel appareil, changement de mot de passe, d'e-mail, d'identifiant ou de double authentification…) ne peuvent plus être désactivées et arrivent toujours sur l'e-mail du compte quand le serveur sait envoyer des e-mails. Les avis sur les comptes des membres passent dans une nouvelle catégorie « Comptes des membres ».
- Changer d'identifiant, et créer un lien invité qui permet d'ouvrir, boire ou fumer, demandent désormais votre mot de passe.
- Activer la double authentification révoque les appareils approuvés avant.
- Les tentatives de connexion de chaque visiteur sont comptées sur sa propre adresse, et les mauvais mots de passe sont aussi limités par compte : un inconnu ne peut plus bloquer la connexion de tout le monde. Un navigateur depuis lequel le membre s'est déjà connecté se connecte même quand son compte est bloqué, avec ou sans double authentification, et le blocage apparaît dans le journal d'audit.

### Nouveautés
- Cette fenêtre « Quoi de neuf ? » : après chaque mise à jour, les administrateurs voient ce qui a changé. Elle se rouvre depuis Administration et depuis le bas du menu latéral.
- Le panneau d'un vin montre ses mouvements de stock : qui a ajouté, ouvert, bu, déplacé, changé le prix ou corrigé ses bouteilles, et quand.
- Administration → Gestion des membres : supprimer tout de suite le compte d'un membre, exporter ses données, et programmer ou annuler la suppression d'un compte, y compris pour un membre désactivé.
- Analyses : la carte du monde se zoome, se déplace et s'affiche en plein écran ; les régions proches se séparent quand on zoome.

### Améliorations
- Les collections sont partagées par le foyer : chaque membre voit et remplit toutes les collections, et une collection reste quand son auteur s'en va.
- Profil → Connexion et sécurité réunit identifiant, e-mail, mot de passe, double authentification et verrouillage de l'app dans une seule carte. Le nom affiché et le nom personnalisé de l'app ont leurs propres champs.
- Supprimer un compte supprime désormais les données personnelles du membre (souhaits, objectifs, modèles, scans d'étiquettes) ; bouteilles, dégustations et collections restent au foyer.

### Corrections
- L'historique d'un vin et ses boutons Restaurer ne disparaissent plus après 90 jours : le nettoyage du journal d'audit garde l'historique de chaque vin et bouteille.
- Boire, déplacer ou compter une bouteille ne change plus la date à laquelle elle a été finie : les analyses de consommation et l'objectif du mois restent justes.
- Quand le serveur est injoignable, l'app n'attend plus indéfiniment, et pendant le redémarrage de la base elle dit que le serveur est momentanément indisponible au lieu d'une erreur.
- Les écrans se mettent à jour aussitôt après tout changement du stock (historique, objectif, suggestions, badges, statistiques, budget).
- Les lecteurs d'écran atteignent les listes déroulantes des fenêtres de formulaire et le menu d'actions des lignes d'un vin ; les textes secondaires sont plus lisibles.
