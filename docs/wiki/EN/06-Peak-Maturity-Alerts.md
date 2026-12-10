# Configure drinking window alerts

## TL;DR
Enter a wine's **drinking window** (the first and last year it is good to drink): Glou shows its maturity on its card and tells you when it enters its drinking window. The **peak** is the best moment *inside* that drinking window.

## Prerequisites
- At least one wine of category **Wine** or **Sparkling** in your cellar.
- The drinking window applies to these two categories only: a spirit or a cigar shows no maturity.

## Action

### 1. Set the drinking window

1. Open a wine's card (**Edit**) or add one.
2. Under **Drinking window**, fill in **Start** (first year of the drinking window), e.g. `2027`, and **End** (last year), e.g. `2035`.
3. If needed, pick the **Consumption curve**: it says how readiness evolves across the drinking window.
4. Save. The maturity is computed immediately.

> [!TIP]
> One of the two years is enough: if only the end is set, the calculation uses the same year as the start.

### 2. Read the maturity: four steps, two sources

Glou uses the same four words, in the same order, for the maturity **based on your dates** and for the maturity **based on your tasting**:

| Step | Based on your dates (drinking window) | Based on your tasting |
| :--- | :--- | :--- |
| **Too young** | Before the drinking window | "Too young" |
| **Ready to drink** | Inside the drinking window, curve under 90% | "Ready to drink" (formerly "At its best") |
| **At its peak** | Inside the drinking window, curve at 90% or more | "At its peak" |
| **Past its best** | After the drinking window | "Past its best" |

A wine without a drinking window shows **No drinking window** and has no step.

- **On the card**, the step is always the one based on your dates, with its icon; a screen reader reads "Ready to drink, based on your dates".
- **In the wine's drawer**, the computed step is written with its source ("Ready to drink · based on your dates"); each tasting shows its own ("Past its best · based on your tasting"). When they differ, both stay visible.
- A **Plateau** curve is at 100% across the whole drinking window: the wine is "At its peak" from start to end.

### 3. Sort by tasting urgency

In the filters, the **Tasting urgency** sort (based on your dates) orders the wines: **Past its best**, then **At its peak**, then **Ready to drink**, then **Too young**, then those without a drinking window. A tasting does not change this order.

### 4. Pause or resume an alert

In the notification bell, click the bell icon on the right of the wine's row, or open the wine and use **Pause alert** under its drinking window.

- The alert disappears from the bell.
- On the card, the drinking window stays, greyed out, without a step.
- To resume, open the wine and click **Resume alert**.

> [!CAUTION]
> Pausing an alert does not change the saved drinking window.

### 5. Notifications

Maturity is recomputed once a day, at 10:00 in the instance's time zone (`TZ`, see [Configuration](./02-Configuration.md)), so that a night-time quiet period does not swallow the notification. When wines **enter their drinking window**, each member receives **a single** notification for the day (email, Gotify, per their preferences, category **Drinking window open**): "… enters its drinking window" when there is only one, otherwise a digest of the first ten with a link to the alerts. As maturity changes per calendar year, most wines enter their drinking window on 1 January.

There is **no second alert** when the wine later reaches "At its peak" inside its drinking window. No notification is sent for a wine added, or whose drinking window is edited, while already inside it: it shows up directly in the list and in the bell.

### 6. Consumption plan and dashboard

The consumption plan (for the drinking window) and the analytics **Tasting urgency** counter only keep the wines **At its peak** or **Past its best**. A wine only "Ready to drink" is not listed there.

## Troubleshooting

| Error / Behaviour | Resolution |
| :--- | :--- |
| **The drinking window fields do not appear** | They are only available for the **Wine** and **Sparkling** categories. Check the category chosen. |
| **The step does not appear after saving** | The server computes it on save. Refresh the page if the card does not update. |
| **A wine inside its drinking window is not "At its peak"** | Expected: its curve must reach 90% this year. Pick another consumption curve if this one does not suit it. |
| **The step is wrong** | The calculation uses the server's current year. If the server is in a different time zone, the reference year can be off by one at the very start or end of the year. |
