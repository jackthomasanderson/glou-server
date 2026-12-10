# Consulter la source d'un champ & restaurer une valeur antérieure

## TL;DR
Chaque champ de la description d'un vin peut afficher l'origine de sa valeur. Chaque modification est conservée dans l'historique du vin, avec les mouvements de ses bouteilles, et vous pouvez restaurer un champ de la description à une valeur antérieure.

## Prérequis
* Un vin (ou un cigare) ayant au moins une modification dans son historique pour voir la restauration en action.

## Action

### Vérifier l'origine d'une valeur
1. Ouvrez le vin (son tiroir).
2. Une valeur qui ne vient pas d'une saisie manuelle est marquée à côté d'elle :
   - badge **Import CSV** : remplie via l'onboarding ou un import CSV en masse.
   - badge **Scan (OCR)** : lue sur une photo d'étiquette par le [scan d'étiquette](./26-Scan-Etiquette.md) (nom, producteur, millésime, catégorie, contenance).
   - **selon Vivino** (ou **selon** suivi du nom du site) : reçue d'une source via **Compléter depuis Vivino** ou **Compléter depuis un lien**, après l'avoir cochée dans l'écran de revue. La mention est un lien vers la page d'origine (voir [Compléter depuis Vivino ou un lien](./33-Completer-Depuis-Vivino-Ou-Un-Lien.md)).
3. Un champ sans badge ni mention a été saisi manuellement (la saisie manuelle est la valeur par défaut implicite et n'est pas marquée). Modifier une valeur à la main retire sa mention : la valeur est à vous.

### Voir les mouvements de ses bouteilles
1. Dans le même tiroir, la section **Mouvements** liste, du plus récent au plus ancien, chaque changement du nombre de bouteilles (de cigares) du vin ou de leur prix : qui l'a fait (un membre, ou un invité par son nom), quand, ce qui s'est passé, dans quelle cave, et l'écart (« +6 », « −1 »). Par exemple « 6 bouteilles ajoutées · Garage +6 », « 2 bouteilles déplacées vers Cuisine », « 1 bouteille ouverte · Cuisine », « Nombre corrigé : 4 → 3 (cassée, offerte ou perdue) −1 », « Prix de 2 bouteilles : 20 € → 25 € », « Bouteille remise avec les autres », « 1 bouteille mise à la corbeille ».
2. Chaque façon de changer le stock est notée : le formulaire, le scan d'étiquette, l'import CSV, la liste d'envies, l'inventaire, le plan de consommation, une dégustation, une étiquette QR/NFC, un changement fait hors ligne (une seule fois, à son envoi), un invité, les actions groupées et la corbeille.
3. Le journal a commencé à la mise à jour qui l'a apporté, avec une ligne par vin : « Mise à jour : 9 en cave ». Rien d'antérieur n'est reconstitué ; l'historique des modifications d'avant reste dans la section **Historique** en dessous. Un membre dont le compte a été supprimé apparaît comme « Membre supprimé ».
4. Dix mouvements sont affichés, **Voir les N mouvements** montre les autres. Les mouvements ne sont jamais supprimés par le nettoyage du journal d'audit.

### Consulter l'historique des modifications
1. Dans le même tiroir, ouvrez la section **Historique** (affichée uniquement si au moins une modification a été enregistrée).
2. Elle liste les modifications les plus récentes (jusqu'à 10), chacune avec l'auteur du changement, une description de ce qui a changé et la date. Elle mêle les changements de la **description** du vin et les mouvements de ses bouteilles : « Bouteilles ajoutées », « Nombre corrigé : 6 → 4 » (avec son motif), « 2 bouteilles déplacées vers Cuisine », « Prix de 2 bouteilles : 20 € → 25 € », « Vins regroupés », « Nombre vérifié ».

### Restaurer une valeur antérieure
1. Dans la section Historique, repérez le champ à restaurer et cliquez sur **Restaurer** à côté de la valeur souhaitée.

   > [!CAUTION]
   > Seule une valeur de la **description** du vin se restaure. Le niveau de remplissage (bouteille entamée), un nombre de bouteilles, un déplacement, un changement de prix et une ligne issue d'un regroupement (« Vins regroupés », ou fusionnée par la mise à jour) ne sont pas restaurables : il n'y a pas de bouton **Restaurer**. Pour revenir sur un nombre, utilisez **Ajouter des bouteilles** ou **Corriger le nombre**.

2. Confirmez dans la boîte de dialogue qui apparaît.
3. Le champ reprend immédiatement cette valeur. La restauration elle-même est enregistrée comme une nouvelle entrée d'historique (marquée comme restauration, pas comme une modification classique) afin que le journal d'audit reste exact.

## Le pare-feu (troubleshooting)

| Erreur / Comportement | Solution |
| :--- | :--- |
| **Aucun badge de source n'apparaît sur un champ que j'ai importé en CSV** | Les badges ne s'affichent que sur `name`, `producer`, `vintage`, `region`, `prix d'achat` et `notes`. Les autres colonnes ne sont pas suivies avec un badge de source. |
| **La restauration échoue avec "valeur absente de l'historique"** | La valeur que vous essayez de restaurer n'est plus dans l'historique enregistré pour ce champ (par exemple elle n'a jamais été sauvegardée comme un changement distinct). Vérifiez dans la liste Historique les valeurs disponibles à la restauration. |
| **Je ne trouve pas de bouton Restaurer pour le niveau de remplissage** | Normal : le niveau de remplissage utilise son propre curseur dans la ligne du tiroir du vin plutôt que le mécanisme historique/restauration. |
| **La section Historique n'apparaît pas du tout** | Elle reste masquée tant que le vin n'a aucune modification enregistrée. Un vin fraîchement ajouté sans édition ne l'affiche pas. |
