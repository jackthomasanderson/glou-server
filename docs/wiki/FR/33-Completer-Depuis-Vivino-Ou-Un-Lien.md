# Compléter la fiche d'un vin depuis Vivino ou un lien collé

## TL;DR
**Compléter depuis Vivino** et **Compléter depuis un lien** cherchent un vin sur un site et montrent ce qu'ils ont trouvé dans un écran de revue, champ par champ. Seuls les champs que vous cochez sont écrits, chacun marqué **selon Vivino** (ou le nom du site) avec un lien vers la page d'origine. Les deux sources sont **désactivées par défaut** : un administrateur les active.

## Prérequis
* Un administrateur a activé la source dans **Administration → Configuration système → Données → Compléter les fiches depuis des sites** : **Vivino**, **Coller un lien**, ou les deux. Chaque interrupteur se confirme comme les autres réglages sensibles. Une source désactivée n'affiche aucun bouton nulle part, et l'éteindre retire ses boutons immédiatement.
* Le serveur de l'instance peut joindre internet : la recherche est faite par le serveur, jamais par votre navigateur.
* Un membre connecté. Les invités (lien de partage) n'ont aucun bouton ; ils lisent la note, le prix vu, le bloc de goût et les mentions, en lecture seule.

> [!WARNING]
> Vivino n'offre pas d'accès officiel et ses conditions d'utilisation n'autorisent pas cette lecture : l'administrateur qui active la source en est responsable. Les membres ne sont pas prévenus individuellement ; le choix de l'administrateur vaut consentement. Pour Vivino, le serveur n'envoie que le producteur, le nom et le millésime du vin, rien sur vos caves ni sur vos membres. Pour un lien, seule l'adresse collée est contactée.

## Action

### Compléter un vin existant
1. Ouvrez le vin (son tiroir). La section **Compléter la fiche** propose **Compléter depuis Vivino** (vins et bulles seulement, Vivino ne couvre ni les spiritueux ni les cigares) et **Compléter depuis un lien** (toutes les catégories).
2. **Compléter depuis Vivino** cherche avec le producteur, le nom et le millésime. Sans producteur, le bouton est indisponible, avec **Indiquez le producteur.** dessous. La recherche prend quelques secondes, parfois jusqu'à une vingtaine ; vous pouvez continuer pendant ce temps.
3. **Compléter depuis un lien** : collez l'adresse de la page d'un vin et touchez **Chercher**. Glou lit les données que la page publie sur le produit (JSON-LD et OpenGraph) ; une page qui n'en publie pas ne donne rien.
4. L'écran de revue s'ouvre (voir ci-dessous). **Appliquer** écrit les champs cochés ; **Annuler** n'écrit rien.

### Pendant l'ajout d'un vin
1. Dans le formulaire d'ajout d'un vin ou de bulles, dès que le nom et le producteur sont saisis (et 2 secondes après la dernière frappe), Glou cherche seul une fiche Vivino. Une ligne du formulaire dit où il en est : **Recherche d'une fiche Vivino…**, puis **Une fiche Vivino correspond.** avec **Voir les propositions**, **Aucune fiche Vivino ne correspond pour l'instant.** quand rien ne correspond, ou **Vivino ne répond pas pour l'instant.** quand Vivino est injoignable, illisible ou qu'il y a trop de recherches (le bouton **Compléter depuis Vivino** donne alors le message exact)
2. **L'enregistrement n'attend jamais la recherche** : vous pouvez ajouter les bouteilles à tout moment, rien de Vivino n'est écrit sans la revue.
3. Modifier le nom, le producteur ou le millésime retire les propositions et relance une recherche.
4. Les deux mêmes boutons sont dans le formulaire d'ajout, et travaillent sur ce qui est déjà saisi. Le formulaire de modification n'a pas de bouton ; passez par le tiroir.

### L'écran de revue
* Chaque champ que la source connaît est listé avec sa **valeur actuelle**, la **valeur proposée** et une case. Les champs vides sont **pré-cochés**, ceux déjà remplis **décochés** : une valeur que vous avez saisie n'est jamais remplacée sans case cochée.
* Ce que Vivino peut proposer : couleur (rouge, blanc ou rosé ; les bulles gardent la leur), cépages, degré, fenêtre de dégustation (une case pour les deux années), région et appellation (la même valeur, une case chacune), profil aromatique (les 5 groupes d'arômes les plus cités) et photo. Un lien collé peut aussi proposer le nom, le producteur et le millésime.
* **Photo** : cochée, Glou la télécharge et la range avec vos photos ; votre navigateur ne charge jamais d'image depuis le site. Si le téléchargement échoue (ou si la photo dépasse 5 Mo), les autres champs cochés sont appliqués et un message le signale.
* **Gardé à part, hors de la valeur de votre cave** : la **Note Vivino** (sur 5, avec le nombre d'avis), le **prix vu** (dans la devise donnée par le site, jamais convertie) et le **Goût selon Vivino** ont chacun leur case. Ils ne comptent ni dans la valeur de votre cave ni dans vos dépenses.
* **Voir la page**, en tête, ouvre la page d'origine.

### Après l'application
* Dans le tiroir, chaque valeur reçue garde **selon Vivino** (ou **selon** suivi du nom du site) à côté d'elle ; la mention est le lien vers la page d'origine. Modifiez la valeur à la main et la mention disparaît : la valeur est à vous. Dans le formulaire de modification, **Reçu d'une source** liste les champs qui portent encore une mention.
* **Sur Vivino** affiche la note et le prix vu, chacun avec sa date de lecture (« lue le … », « lu le … »), marqués **Ne compte pas dans la valeur de votre cave.**
* **Goût selon Vivino** donne la structure en mots, jamais en chiffres (« Corps : plutôt puissant », « Tanins : équilibré » ; aussi la sucrosité, l'acidité et, pour des bulles, l'effervescence) et les **Arômes les plus cités**.
* Une nouvelle recherche ne remplace la note, le prix vu ou le goût que si vous cochez leur case ; la date de lecture dit s'ils sont récents.
* Chaque modification est dans l'historique du vin, comme toute saisie (voir [Transparence des Sources & Historique](./18-Transparence-Sources-Historique.md)).

> [!NOTE]
> Glou garde les recherches en mémoire pour ne pas redemander à Vivino : 30 jours pour un vin trouvé, 1 jour pour un vin introuvable, 500 vins au plus. Cette mémoire est perdue au redémarrage du serveur, c'est voulu. Les requêtes vers Vivino partent une par une, à quelques secondes d'intervalle.

## Le pare-feu (troubleshooting)

| Erreur / Comportement | Solution |
| :--- | :--- |
| **Aucun bouton « Compléter depuis… »** | La source est désactivée : un administrateur l'active dans **Administration → Configuration système → Données**. Pour un spiritueux ou un cigare, seul **Compléter depuis un lien** existe. Les invités n'ont jamais les boutons. |
| **Le bouton est visible mais indisponible** | Hors ligne : la recherche a besoin du réseau. Pour Vivino, aussi quand le producteur est vide (**Indiquez le producteur.**). |
| **« Aucune fiche Vivino ne correspond assez à ce vin. »** | Glou préfère ne rien proposer plutôt que deviner. Vérifiez le producteur, le nom et le millésime, ou utilisez **Compléter depuis un lien** avec la bonne page Vivino. |
| **« Vivino ne connaît ce producteur qu'en une autre couleur. »** | Vivino connaît ce producteur, mais pas dans la couleur de votre vin : rien n'est proposé. |
| **« Vivino est indisponible, réessayez dans quelques minutes. »** | Vivino ne répond pas ou a demandé de ralentir. Après un refus, Glou n'envoie plus rien à Vivino pendant 15 minutes. |
| **« Vivino a changé ses pages, cette source est momentanément inutilisable. »** | Vivino a changé le format de ses pages. La source par lien continue de fonctionner ; une mise à jour de Glou est nécessaire pour Vivino. |
| **« Trop de recherches, réessayez dans quelques minutes. »** | Chaque membre peut lancer 30 recherches par tranche de 10 minutes, recherches automatiques du formulaire d'ajout comprises. Une recherche servie par la mémoire ne compte pas. |
| **« Cette page ne publie aucune donnée lisible sur le vin. » / « Cette page ne répond pas. »** | La page collée ne publie pas de données produit structurées, ou est injoignable. Essayez une autre page du même vin. |
| **« Cette page est trop volumineuse pour être lue. »** | La page dépasse 5 Mo. |
| **« Cette source a été désactivée par l'administrateur. »** | La source a été éteinte pendant que la page était ouverte. |
| **La valeur de la cave n'a pas bougé après avoir appliqué un prix** | Attendu : le prix vu et la note Vivino ne comptent jamais dans la valeur de la cave ni dans les dépenses, qui utilisent votre valeur estimée, sinon votre prix d'achat. |
