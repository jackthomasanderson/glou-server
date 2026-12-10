# Complete a wine's sheet from Vivino or a pasted link

## TL;DR
**Complete from Vivino** and **Complete from a link** look a wine up on a website and show what they found in a review screen, field by field. Only the fields you check are written, each marked **according to Vivino** (or the site's name) with a link to the page of origin. Both sources are **off by default**: an administrator switches them on.

## Prerequisites
* An administrator has switched the source on in **Administration → System Configuration → Data → Complete records from websites**: **Vivino**, **Paste a link**, or both. Each switch is confirmed like the other sensitive settings. A source switched off shows no button anywhere, and switching it off removes its buttons at once.
* The instance's server can reach the internet: the search is made by the server, never by your browser.
* A connected member. Guests (share link) have no button; they read the rating, the price seen, the taste block and the mentions, read only.

> [!WARNING]
> Vivino offers no official access and its terms of use do not allow this reading: the administrator who switches the source on is responsible for it. Members are not warned individually; the administrator's choice stands for their consent. For Vivino, the server only sends the wine's producer, name and vintage, nothing about your cellars or your members. For a link, only the pasted address is contacted.

## Action

### Complete an existing wine
1. Open the wine (its drawer). The **Complete the sheet** section shows **Complete from Vivino** (wines and sparkling only, Vivino does not cover spirits or cigars) and **Complete from a link** (every category).
2. **Complete from Vivino** searches with the producer, the name and the vintage. Without a producer the button is unavailable, with **Enter the producer.** under it. The search takes a few seconds, sometimes up to about twenty; you can keep working meanwhile.
3. **Complete from a link**: paste the address of a wine page and press **Search**. Glou reads the data the page publishes about the product (JSON-LD and OpenGraph); a page that publishes none gives nothing.
4. The review screen opens (see below). **Apply** writes the checked fields; **Cancel** writes nothing.

### While adding a wine
1. In the add form of a wine or a sparkling wine, once the name and the producer are typed (and 2 seconds after the last keystroke), Glou looks for a Vivino page by itself. A line in the form says where it stands: **Looking for a Vivino page…**, then **A Vivino page matches.** with **See the proposals**, **No Vivino page matches for now.** when nothing matches, or **Vivino is not answering for now.** when Vivino is unreachable, unreadable or there were too many searches (the **Complete from Vivino** button then gives the exact message)
2. **Saving never waits for the search**: you can add the bottles at any time, nothing from Vivino is written without the review.
3. Changing the name, the producer or the vintage withdraws the proposals and starts a new search.
4. The same two buttons are in the add form, working on what is already typed. The edit form has no button; use the drawer.

### The review screen
* Each field the source knows is listed with its **current value**, the **proposed value** and a box. Empty fields are **pre-checked**, filled ones are **unchecked**: a value you typed is never replaced unless you check its box.
* What Vivino can propose: colour (red, white or rosé; sparkling keep theirs), grape varieties, strength, drinking window (one box for both years), region and appellation (the same value, one box each), aromatic profile (the 5 most cited aroma groups) and photo. A pasted link can also propose the name, the producer and the vintage.
* **Photo**: if checked, Glou downloads it and keeps it with your photos; your browser never loads an image from the site. If the download fails (or the photo is over 5 MB), the other checked fields are applied and a message says so.
* **Kept apart, outside your cellar's value**: the **Vivino rating** (out of 5, with the number of ratings), the **price seen** (in the currency the site gives, never converted) and the **taste according to Vivino** each have their own box. They count neither in your cellar's value nor in your spending.
* **See the page** at the top opens the page of origin.

### After applying
* On the drawer, each value received keeps **according to Vivino** (or **according to** followed by the site's name) next to it; the mention is the link to the page of origin. Change the value by hand and the mention goes away: the value is yours now. In the edit form, **Received from a source** lists the fields that still carry a mention.
* **On Vivino** shows the rating and the price seen, each with its reading date ("read on …"), marked **Not counted in your cellar's value.**
* **Taste according to Vivino** shows the structure in words, never in figures ("Body: rather full", "Tannins: balanced"; also sweetness, acidity and, for a sparkling wine, fizz) and the **Most cited aromas**.
* A new search replaces the rating, the price seen or the taste only if you check their box; the reading date tells how fresh they are.
* Each change is in the wine's history, like any edit (see [Field Source Transparency & History](./18-Field-Source-Transparency-History.md)).

> [!NOTE]
> Glou keeps searches in memory to avoid asking Vivino twice: 30 days for a wine found, 1 day for a wine not found, 500 wines at most. This memory is lost when the server restarts, on purpose. Requests to Vivino go one at a time, a few seconds apart.

## The firewall (troubleshooting)

| Error / Behavior | Fix |
| :--- | :--- |
| **No "Complete from…" button** | The source is off: an administrator switches it on in **Administration → System Configuration → Data**. For a spirit or a cigar, only **Complete from a link** exists. Guests never have the buttons. |
| **The button is visible but unavailable** | Offline: the search needs the network. For Vivino, also when the producer is empty (**Enter the producer.**). |
| **"No Vivino page matches this wine closely enough."** | Glou prefers proposing nothing to guessing. Check the producer, the name and the vintage, or use **Complete from a link** with the right Vivino page. |
| **"Vivino only knows this producer in another colour."** | Vivino has this producer, but not in the colour of your wine: nothing is proposed. |
| **"Vivino is unavailable, try again in a few minutes."** | Vivino does not answer or asked to slow down. After a refusal, Glou sends nothing to Vivino for 15 minutes. |
| **"Vivino has changed its pages: this source is unusable for now."** | Vivino changed the format of its pages. The link source keeps working; a Glou update is needed for Vivino. |
| **"Too many searches, try again in a few minutes."** | Each member can make 30 searches per 10 minutes, the automatic ones of the add form included. A search answered from memory does not count. |
| **"This page publishes no readable data about the wine." / "This page does not answer."** | The pasted page has no structured product data, or is unreachable. Try another page for the same wine. |
| **"This page is too large to be read."** | The page is over 5 MB. |
| **"This source has been turned off by the administrator."** | The source was switched off while the page was open. |
| **The cellar's value did not change after applying a price** | Expected: the price seen and the Vivino rating never count in the cellar's value or spending, which use your estimated value, else your purchase price. |
