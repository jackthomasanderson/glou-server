# Glou release notes

What each version changes, written for administrators and shown in the "What's New?" window after an update (FEAT-115).
`CHANGELOG.md` stays the technical reference. Every change users will notice adds one line here and the same line in
`RELEASE_NOTES.fr.md`, under "Upcoming", in the section that fits: Points of attention, Security, New, Improved, Fixed,
Removed. Points of attention only say what is left to do or to know after the update, never what to do before it.
One plain-text line per note, no Markdown. Releasing moves the upcoming notes under the new `## vYYYY.MM[.PATCH]` heading.

## Upcoming

## v2026.12.5

### Fixed
- Completing a sheet from Vivino or a link now proposes only the fields of the category's form (grapes proposed for a sparkling wine were lost), no longer takes a shop's name for the wine's, no longer proposes another producer whose name contains the one typed, and reads "Ageing" instead of "Unoaked"; the edit form shows the values received from a source again.

## v2026.12.4

### Fixed
- Complete from Vivino finds many more wines, and no longer proposes another wine of the same estate, such as its second wine, for the wine typed.

## v2026.12.3

### Fixed
- Complete from Vivino works again for a wine without a vintage, which until now always ended with "Vivino has changed its pages".

## v2026.12.2

### Fixed
- Complete from Vivino finds wines again since Vivino changed its pages, including wines no longer for sale, and the add form now tells "No Vivino page matches for now" apart from "Vivino is not answering for now".

## v2026.12.1

### New
- Import a file from the Bottles, Cigars and Cellars pages when they are empty, and from the header of the Bottles and Cigars pages once they have some: the preview shows each column of the file with what it fills, and you can choose what each one holds, for example a "Cuvée perso" column for the name.
- Tastings: select several tastings in the journal, across its pages and searches, and delete them at once after one confirmation. The stock does not change.
- The add form remembers the last cellar chosen on this device, one for bottles and one for cigars, and offers it for the next add; the cellar of the page you add from still comes first.
- Select all in the selection mode of Bottles, Cigars and the tasting journal: the whole page, then everything matching the filters, with no 500 limit any more; a large bulk action shows its progress and can relaunch the rest if it stops part way.
- Audit log: deleting a tasting is now noted there, with the member, the wine and the day tasted, and a bulk delete takes a single entry with the number of tastings deleted.
- Complete a sheet from Vivino or from the address of a page: on a wine's drawer and in the add form, a review screen shows field by field what would change, and only the boxes you check are written, with the mention « according to Vivino »; the rating, the price seen and the taste according to Vivino are kept apart, outside your cellar's value. Each source is switched on in Administration → System configuration, off by default.

### Improved
- Maturity: the same four words everywhere, "Too young", "Ready to drink", "At its peak" and "Past its best", based on your dates on the cards and based on your tasting in the journal ("At its best" becomes "Ready to drink"); a wine is "At its peak" from 90% of its curve, and the consumption plan and the tasting urgency counter now only keep the wines at their peak or past their best, so their figures may drop.
- Bottles, Cigars and each category: "Add" moves to the page header, last at the right after "Stock count" and "Import a file"; on a phone the buttons, tabs, menus, switches and check boxes of the main pages offer at least 44 px under the finger, and Profile no longer scrolls sideways.

### Fixed
- The aromatic profile of a wine or sparkling wine can now be seen and corrected in the form, under Show more, with a limit of 500 characters; it only appeared for a spirit.
- Bottles, Cigars and Collections: removing the last items of the last page now shows the new last page instead of a blank one.

## v2026.12.0

### Points of attention
- E-mail with the STARTTLS security is no longer sent when the mail server does not switch to encryption. If e-mail stopped after the update and your relay has no STARTTLS, choose "No encryption (trusted local relay)" in Administration → System Configuration → Email, then test the connection.

### Security
- With STARTTLS, the connection to the mail server must now be encrypted, so the SMTP password can no longer leak in clear text. A third choice, "No encryption (trusted local relay)", is for a relay on your own network.
- Wrong two-factor codes typed when turning two-factor off, generating backup codes, trusting a device or confirming an administrator action now count toward the same 5-attempt lock as at sign-in.

### Improved
- The category names are the same on every page: the wishlist and the Analytics category breakdown use the app's own words, and the cigar category is just "Cigar".
- Profile: one sentence says which settings save on their own; the text-field buttons say what they save, stay greyed out until something changed, and leaving with an unsaved change asks first. Every save confirms with the same message.
- Profile → Active sessions: the location is labelled as approximate, each session shows when it signed in, and one button signs out every other session.
- Wishlist: an observed price at or below a wish's ceiling is now marked in the list, and no longer sends a message about the price you just typed. The "Price opportunities" alert category is gone from the notification settings.
- The old free-text collection label of a wine, which no screen showed any more, becomes real collections: you may find new collections named after those labels. The Collection column of the CSV export and import now lists a wine's collections.

### Fixed
- File import: CellarTracker and Vivino exports import as they are, non-vintage wines (NV, SA) are accepted, errors name the wine and the column in your language, and the preview counts only what will be added.
- Rating a bottle right after I'm drinking one saves the tasting on that bottle, and no longer offers to take a second one out of stock.
- When the server receives too many requests, the app says so and how long to wait, instead of "Cannot reach the server", and the setup guide no longer reopens because of it.
- Offline: a sync conflict fits a phone screen, shows the server's current value and can always be answered, even with another window open. The stock check says when it needs the network.
- On a phone: the add-bottle form leaves the screen to its fields, every wishlist action can be reached, tabs show that more are hidden, and buttons are easier to tap.
- A failed backup is one compact banner that can be hidden, and Administration explains what happened and what to do.
- Setup guide: View my cellar opens your cellar, and the last step shows what your instance really holds.
- Labels are no longer cut in the sidebar, the administration tabs are in a row, the cellar map uses the page width, and a suggested photo must match the wine's name or producer.
- Invalid values in the bottle form (negative price, alcohol above 100 %, names too long) are flagged on their field, and the French CSV export writes the categories in French.
- Every confirmation window looks and behaves the same way, and a window or drawer opened from the keyboard always receives the focus.
- Analytics: at the closest zoom of the world map, spread regions no longer overlap a neighbouring region's marker.
- In a wine's drawer, Full on a bottle just opened no longer looks already selected: pressing it puts the bottle back with the others.
- Trash: each line says how many it holds, one bottle included, and which line it was (cellar and price); trashing a line of several says how to remove only some of them.
- Analytics: Global valuation says No price entered instead of 0 € when no bottle has a price, and how many have none when some are missing.
- Scan: a bottle added by scanning now keeps the label photo as its photo, unless you untick Use this photo for the record.
- Cellar names are saved without spaces before or after them, and a name made only of spaces is refused.
- Making a cellar's grid smaller while bottles or cigars are placed in the rows or columns it removes is refused, naming the slots to empty first; they used to disappear from the plan.
- The monthly consumption goal counts each cigar smoked from a box, like Analytics; it used to count a box only once empty, as one.
- The audit log records the values a bottle or a box really got, including what the change cleared (a box closed again: its count and opening date). Errors about cigars in a bulk edit or a count now say cigars.
- The default purchase day of new bottles is today where the server is, so bottles bought together near midnight no longer land on two lines.
- Undo after putting a wine in the trash now appears at the top right like every other Undo, waits while the mouse or the keyboard is on it, and each trashed wine keeps its own.
- A failed avatar change, or a failed change of a wine's collections, is now said even after leaving the page; copying a member's temporary password works over plain HTTP.
- Screen readers now reach a tooltip opened inside a window or a drawer.
- Typing right after closing a window or a drawer no longer loses the first keys.
- Decimal numbers use the comma in French: liquid stock, average ratings, humidor humidity and temperatures, serving temperatures and backup sizes.
- After confirming you leave a page with unsaved changes, Back and Forward no longer stop on a step that does nothing; signing out from the lock screen asks first, and More > Administration while already there asks nothing.
- A file that is not an image, or a photo cut short or damaged, is now refused with a clear message when it is added to a wine, as a profile picture or for a label scan, instead of showing as a broken photo.
- A change made offline that reached the server while the network dropped no longer shows as a false conflict when it is sent again: it is recognised and applied only once.

## v2026.11.4

### Points of attention
- Guest links with no expiry date, or opening every cellar for more than 30 days, now expire 30 days after this update. Make a new link limited to the right cellars or collections for a guest who still needs one.
- If the web app is reached directly, without a reverse proxy in front of it, set TRUSTED_PROXY_HOPS=0 in .env and restart. If your compose file overrides the command of the web service, remove that override.
- Analytics → Added, Deleted and Restored now count bottles and cigars from the new stock movements and start again from this update.

### Security
- Security alerts (new device sign-in, password, e-mail, username or two-factor changes…) can no longer be turned off and always reach the account e-mail when the server can send e-mail. The notices about members' accounts move to a new "Member accounts" category.
- Changing your username, and creating a guest link that lets the guest open, drink or smoke, now ask for your password.
- Turning two-factor authentication on revokes the devices trusted before.
- Each visitor's sign-in attempts are now counted on their own address, and wrong passwords are also limited per account: a stranger can no longer block everyone's sign-in. A browser the member already signed in from still signs in while their account is locked, with or without two-factor, and the lock shows in the audit log.

### New
- This "What's New?" window: after each update, administrators see what changed. It opens again from Administration and from the bottom of the sidebar.
- A wine's drawer shows its stock movements: who added, opened, drank, moved, repriced or corrected its bottles, and when.
- Administration → Member Management: delete a member's account now, export a member's data, and schedule or cancel the deletion of an account, also for a deactivated member.
- Analytics: the world map can be zoomed, moved and shown full screen; nearby regions come apart when you zoom in.

### Improved
- Collections are shared by the household: every member sees and fills every collection, and a collection stays when its author leaves.
- Profile → Sign-in and security gathers username, e-mail, password, two-factor and the app lock in one card. The display name and the custom app name moved to their own fields.
- Deleting an account now deletes the member's personal data (wishlist, goals, presets, label scans); bottles, tastings and collections stay for the household.

### Fixed
- A wine's history and its Restore buttons no longer disappear after 90 days: the audit-log clean-up keeps the history of every wine and bottle.
- Drinking, moving or counting a bottle no longer changes the date it was finished, so the consumption analytics and the monthly goal stay right.
- When the server cannot be reached the app no longer waits forever, and while the database restarts it says the server is temporarily unavailable instead of an error.
- Screens refresh at once after any change to the stock (history, goal, suggestions, badges, statistics, budget).
- Screen readers reach the drop-down lists of form windows and the actions menu of a wine's lines; secondary text is easier to read.
