import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import i18next from 'i18next';
import en from '../../public/locales/en/common.json';
import fr from '../../public/locales/fr/common.json';

// #471, FEAT-112 c1: « actif » is the internal name of a bottle or a cigar
// (design.md glossary), never a word the member reads. The adjective that
// describes something else stays; each such use is listed below, with its key.

const ADJECTIVAL_FR: Readonly<Record<string, string>> = {
  'wishlist.status.active': 'status of a wish (« Actif / Acquis / Annulé »), not a bottle',
  'adminConfig.network.summary.title': '« Résumé des paramètres actifs »: the settings in force',
};

function leaves(o: Record<string, unknown>, path = ''): [string, string][] {
  return Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string' ? [[`${path}${k}`, v] as [string, string]] : leaves(v as Record<string, unknown>, `${path}${k}.`),
  );
}

describe('vocabulary (FEAT-112)', () => {
  it('French never says « actif » outside the listed adjectival uses', () => {
    const found = leaves(fr).filter(([key, value]) => /(?<![\p{L}\p{N}])actifs?(?![\p{L}\p{N}])/iu.test(value) && !(key in ADJECTIVAL_FR)).map(([key]) => key);
    expect(found).toEqual([]);
  });

  it('English never says « asset »', () => {
    expect(leaves(en).filter(([, value]) => /(?<![\p{L}\p{N}])assets?(?![\p{L}\p{N}])/iu.test(value)).map(([key]) => key)).toEqual([]);
  });

  it('every listed adjectival use still exists and still says « actif » (the list stays honest)', () => {
    const all = new Map(leaves(fr));
    for (const key of Object.keys(ADJECTIVAL_FR)) {
      expect(all.get(key), key).toMatch(/(?<![\p{L}\p{N}])actifs?(?![\p{L}\p{N}])/iu);
    }
  });

  it('a member account reads « Activé » or « Désactivé » (c4)', () => {
    expect(fr.admin.users.statusEnabled).toBe('Activé');
    expect(fr.admin.users.statusDisabled).toBe('Désactivé');
  });

  it('speaks of the cigar, not the bottle, with the cigar context', async () => {
    const i = i18next.createInstance();
    await i.init({ lng: 'fr', resources: { fr: { common: fr } }, defaultNS: 'common', interpolation: { escapeValue: false } });
    expect(i.t('toast.createSuccess')).toBe('Bouteille ajoutée avec succès');
    expect(i.t('toast.createSuccess', { context: 'cigar' })).toBe('Cigare ajouté avec succès');
    expect(i.t('inventoryCount.report.choice.drunk', { count: 2 })).toBe('Bues');
    expect(i.t('inventoryCount.report.choice.drunk', { count: 2, context: 'cigar' })).toBe('Fumés');
    expect(i.t('inventoryCount.report.choice.drunk', { count: 1, context: 'cigar' })).toBe('Fumé');
    expect(i.t('inventoryCount.report.choice.written_off', { count: 2, context: 'box' })).toBe('Cassées / offertes / perdues');
  });

  it('totals that mix bottles and cigars use a neutral word, not "Bouteilles" (analytics)', () => {
    expect(fr.analytics.categories.active).toBe('En stock');
    expect(en.analytics.categories.active).toBe('In stock');
    for (const bundle of [fr, en]) {
      expect(bundle.analytics.maturity.countLabel_other).toBe(bundle === fr ? '{{count}} ({{percent}} %)' : '{{count}} ({{percent}}%)');
      expect(JSON.stringify(bundle.analytics.map.list)).not.toMatch(/bouteille|bottle/i);
    }
  });
});

// #959: a category is named by `categories.*` only, the same word on every page.
describe('category names (#959)', () => {
  const CATEGORIES = ['wine', 'sparkling', 'spirit', 'cigar'] as const;

  it('no other set of translation keys names the four categories', () => {
    for (const bundle of [fr, en]) {
      const categoryKeys = leaves(bundle)
        .map(([key]) => key)
        .filter((key) => CATEGORIES.some((c) => key.endsWith(`categories.${c}`)) && !key.startsWith('categories.'));
      expect(categoryKeys).toEqual([]);
    }
  });

  it('names a category, not its packaging', () => {
    expect(fr.categories).toEqual({ wine: 'Vin', sparkling: 'Bulles', spirit: 'Spiritueux', cigar: 'Cigare' });
    expect(en.categories).toEqual({ wine: 'Wine', sparkling: 'Sparkling', spirit: 'Spirit', cigar: 'Cigar' });
  });
});

// FEAT-119 (#904, ux-ui.md §10.1, §10.14): « fenêtre de dégustation » is the
// one name of the period a wine is good to drink; « apogée » is only the best
// moment inside it.
describe('drinking window vocabulary (FEAT-119)', () => {
  /** Uses of « fenêtre » that are not the drinking window (a dialog). */
  const OTHER_WINDOWS_FR = ['connectivity.panel.conflict', 'traceability.restoreConflict', 'traceability.restoreConflict_spirit', 'traceability.restoreConflict_cigar'];
  const OTHER_WINDOWS_EN = ['traceability.restoreConflict', 'traceability.restoreConflict_spirit', 'traceability.restoreConflict_cigar'];

  it('FEAT-119-AC7 French never says « période idéale », nor « fenêtre » alone for the drinking window', () => {
    const all = leaves(fr);
    expect(all.filter(([, value]) => /période idéale|fenêtre (d'apogée|optimale)/iu.test(value)).map(([key]) => key)).toEqual([]);
    const bare = all
      .filter(([key, value]) => /fenêtres?(?!s| de dégustation| non définie)/iu.test(value) && !OTHER_WINDOWS_FR.includes(key))
      .map(([key]) => key);
    expect(bare).toEqual([]);
  });

  it('FEAT-119-AC7 English says « drinking window », never a bare or « peak » window', () => {
    const bare = leaves(en)
      .filter(([key, value]) => /(?<!drinking |No drinking )window/iu.test(value) && !OTHER_WINDOWS_EN.includes(key))
      .map(([key]) => key);
    expect(bare).toEqual([]);
    expect(leaves(en).filter(([, value]) => /peak (maturity )?window|ideal (tasting )?(period|window)/iu.test(value)).map(([key]) => key)).toEqual([]);
  });

  it('FEAT-119-AC7 « apogée » never names the window: no « Apogée : 2025 – 2030 », no « Alertes d\'apogée »', () => {
    expect(fr.inventory.maturitySuggestion.window).toBe('Fenêtre de dégustation : {{from}} – {{to}}');
    expect(fr.inventory.fields.peakMaturity).toBe('Fenêtre de dégustation');
    expect(fr.alerts.title).toBe('Alertes de fenêtre de dégustation');
    expect(en.alerts.title).toBe('Drinking window alerts');
    expect(fr.notifications.categories.peak).toBe('Fenêtre de dégustation ouverte');
    expect(en.notifications.categories.peak).toBe('Drinking window open');
    expect(fr.inventory.filters.sortOptions.urgency).toBe('Urgence de dégustation');
    expect(fr.inventory.filters.sortOptionsHint.urgency).toBe('Selon vos dates');
  });

  it('FEAT-119-AC7 the wiki page on drinking window alerts uses the same words, in French and in English', () => {
    const wiki = (file: string) => readFileSync(path.resolve(__dirname, '../../../docs/wiki', file), 'utf8');
    const frPage = wiki('FR/06-Alertes-Apogee.md');
    const enPage = wiki('EN/06-Peak-Maturity-Alerts.md');
    expect(frPage).not.toMatch(/période idéale|fenêtre (d'apogée|optimale)|fenêtres?(?!s| de dégustation| non définie)/iu);
    expect(frPage).toContain('entre dans sa fenêtre de dégustation');
    expect(frPage).toContain('Fenêtre de dégustation ouverte');
    expect(enPage).not.toMatch(/(?<!drinking |Drinking )window|peak (maturity )?window/u);
    expect(enPage).toContain('enters its drinking window');
    expect(enPage).toContain('Drinking window open');
  });
});
