<script lang="ts">
  import { liftToastAbove, searchKeys } from 'dusk-dawn';
  import Icon from './ui/Icon.svelte';
  import { tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { COMPARE_MAX } from '../domain/compare';
  import { thisMonthBefore } from '../domain/context';
  import { applyFilter, filterEntries, isFiltering, sortEntries, type Entry, type EntryFilter, type SortMode } from '../domain/entry';
  import { TIER_ORDER, countriesOf, yearsOf } from '../domain/insights';
  import type { TierId } from '../domain/score';
  import { locale, t } from '../i18n/index.svelte';
  import { countryName, countrySearchNames } from '../i18n/countries';
  import { Select } from 'dusk-dawn';
  import { formatMonth } from '../lib/dates';
  import { ledger } from '../state/ledger.svelte';
  import { shareEntryCard } from '../state/share';
  import { ui } from '../state/ui.svelte';
  import EmptyState from './ui/EmptyState.svelte';
  import CompareView from './CompareView.svelte';
  import EntryCard from './EntryCard.svelte';
  import Sheet from './Sheet.svelte';

  let query = $state('');
  // The order chosen is remembered on this phone (style.md §8.6).
  const SORT_KEY = 'ledger.sort';
  const savedSort = (() => {
    try {
      return localStorage.getItem(SORT_KEY);
    } catch {
      return null;
    }
  })();
  let sortMode = $state<SortMode>(savedSort === 'score' || savedSort === 'city' ? savedSort : 'date');
  function chooseSort(mode: SortMode) {
    sortMode = mode;
    try {
      localStorage.setItem(SORT_KEY, mode);
    } catch {
      // Private mode: the order lasts until the app closes.
    }
  }

  // The list settles in, card after card, as the tab opens (style.md §11.2),
  // not as a search or Show more changes it.
  let arriving = $state(true);
  $effect(() => {
    const timer = setTimeout(() => (arriving = false), 900);
    return () => clearTimeout(timer);
  });
  let filter = $state<EntryFilter>({});
  const filtering = $derived(isFiltering(filter));
  // Folded away until asked for, so the list starts high; it stays open while a filter is set.
  let filtersOpen = $state(false);
  const filtersShown = $derived(filtersOpen || filtering);
  const narrowed = $derived(!!query.trim() || filtering);
  const openIds = new SvelteSet<string>();
  const visible = $derived(
    sortEntries(applyFilter(filterEntries(ledger.entries, query, countrySearchNames), filter, ledger.scoreOf), sortMode, ledger.scoreOf),
  );

  // Only what the ledger holds: its countries, its years, every tier.
  const countryOptions = $derived([
    { value: '', label: t('ledger.anyCountry') },
    ...countriesOf(ledger.entries)
      .map((code) => ({ value: code, label: countryName(code) }))
      .sort((a, b) => a.label.localeCompare(b.label, locale())),
  ]);
  const yearOptions = $derived([
    { value: '', label: t('ledger.anyYear') },
    ...yearsOf(ledger.entries).map((y) => ({ value: String(y), label: String(y) })),
  ]);
  const tierOptions = $derived([
    { value: '', label: t('ledger.anyTier') },
    ...TIER_ORDER.map((id) => ({ value: id, label: t(`tierName.${id}`) })),
  ]);
  // A filter on a country or year that's no longer in the ledger lets go.
  $effect(() => {
    if (filter.country && !countryOptions.some((o) => o.value === filter.country)) filter = { ...filter, country: undefined };
    if (filter.year && !yearOptions.some((o) => o.value === filter.year)) filter = { ...filter, year: undefined };
  });

  function clearAll() {
    query = '';
    filter = {};
  }
  const SORTS: { mode: SortMode; key: 'ledger.sortDate' | 'ledger.sortScore' | 'ledger.sortCity'; name?: 'ledger.sortCityName' }[] = [
    { mode: 'date', key: 'ledger.sortDate' },
    { mode: 'score', key: 'ledger.sortScore' },
    // Shown as "A–Z", named in full for screen readers.
    { mode: 'city', key: 'ledger.sortCity', name: 'ledger.sortCityName' },
  ];

  /** Cards are drawn a page at a time, so a long ledger opens quickly. */
  const PAGE = 60;
  let limit = $state(PAGE);
  // A new search or sort starts from the first page again.
  $effect(() => {
    void query;
    void sortMode;
    void filter;
    limit = PAGE;
  });

  interface Group {
    year: string | null;
    /** Every entry in the group, for its count and average. */
    entries: Entry[];
    /** The ones drawn so far. */
    shown: Entry[];
    average: number | null;
  }

  /** Sorted by date, the list is broken into years with a small summary each. */
  const groups = $derived.by(() => {
    if (sortMode !== 'date') return [{ year: null, entries: visible, shown: visible.slice(0, limit), average: null } as Group];
    const out: Group[] = [];
    visible.forEach((e, i) => {
      const year = e.date.slice(0, 4);
      let group = out[out.length - 1];
      if (group?.year !== year) out.push((group = { year, entries: [], shown: [], average: null }));
      group.entries.push(e);
      if (i < limit) group.shown.push(e);
    });
    for (const g of out) {
      const scores = g.entries.map(ledger.scoreOf).filter((s): s is number => s !== null);
      g.average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    }
    return out.filter((g) => g.shown.length);
  });

  /** "In November 2024 you were in Lisbon": the latest visit from this month in an earlier year. */
  const memory = $derived(thisMonthBefore(ledger.entries)[0] ?? null);

  const compared = $derived(ui.compareIds.map((id) => ledger.find(id)).filter((e): e is Entry => !!e));
  // Drop deleted entries from the comparison.
  $effect(() => {
    if (compared.length !== ui.compareIds.length) ui.compareIds = compared.map((e) => e.id);
  });

  function toggleCompare(entry: Entry) {
    if (!ui.toggleCompare(entry.id, COMPARE_MAX)) ui.notify(t('compare.full', { max: COMPARE_MAX }));
  }

  function focus(id: string) {
    ui.compareOpen = false;
    ui.showInLedger(id);
  }

  function toggle(id: string) {
    if (!openIds.delete(id)) openIds.add(id);
  }

  // Arriving from the map: expand and scroll to the chosen entry.
  $effect(() => {
    const id = ui.focusEntryId;
    if (!id) return;
    ui.focusEntryId = null;
    clearAll();
    openIds.add(id);
    // Make sure the card is drawn, wherever it falls in the list.
    void tick().then(() => {
      limit = Math.max(limit, ledger.entries.length);
      return tick();
    }).then(() => {
      const card = document.getElementById(`card-${id}`);
      card?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      // Light the card's frame for a moment so the eye finds it.
      card?.classList.add('arrived');
      setTimeout(() => card?.classList.remove('arrived'), 700);
    });
  });

  // Deleting is undoable for a few seconds instead of confirmed (style.md §8.12).
  async function remove(entry: Entry) {
    try {
      const removed = await ledger.deleteEntry(entry.id);
      if (!removed) return;
      ui.notify(t('toast.deleted', { title: removed.city }), 'info', {
        label: t('action.undo'),
        run: () =>
          void ledger.restoreEntry(removed).catch((err: unknown) => {
            console.error('Undo failed:', err);
            ui.notify(t('toast.saveFailed'), 'error');
          }),
      });
    } catch (err) {
      console.error('Delete failed:', err);
      ui.notify(t('toast.deleteFailed'), 'error');
    }
  }

  async function share(entry: Entry) {
    try {
      await shareEntryCard(entry);
    } catch (err) {
      console.error('Share card failed:', err);
      ui.notify(t('toast.shareFailed'), 'error');
    }
  }
</script>

<div id="viewLogbook" role="tabpanel" aria-labelledby="tabLogbook">
  <div class="logbook-header">
    <h2>{t('ledger.title')}</h2>
    <!-- The tab's badge already counts the cities: a count here only while searching. -->
    <span class="logbook-count" id="logbookCount" role="status"
      >{narrowed ? t('ledger.matches', { count: visible.length, total: ledger.entries.length }) : ''}</span
    >
  </div>

  <div class="logbook-controls">
    <div class="search-row">
      <label class="search-field search-bar">
        <Icon name="search" />
        <input
          type="search"
          id="searchLogbook"
          class="input"
          placeholder={t('ledger.search')}
          aria-label={t('ledger.search')}
          enterkeyhint="search"
          bind:value={query}
          use:searchKeys
        />
      </label>
      {#if ledger.entries.length > 1}
        <button
          type="button"
          class="btn-icon filter-toggle"
          id="btnFilter"
          class:is-active={filtering}
          aria-expanded={filtersShown}
          aria-controls="filterRow"
          aria-label={filtering ? t('ledger.filterOn') : t('ledger.filter')}
          title={t('ledger.filter')}
          onclick={() => (filtersOpen = !filtersShown)}
        >
          <Icon name="filter" size={20} />
        </button>
      {/if}
    </div>
    <div class="sort-row">
      <span class="t-field-label" id="sortLabel">{t('ledger.sort')}</span>
      <div class="segmented" role="radiogroup" aria-labelledby="sortLabel">
        {#each SORTS as s (s.mode)}
          <button type="button" role="radio" data-sort={s.mode} aria-checked={sortMode === s.mode} aria-label={s.name && t(s.name)} onclick={() => chooseSort(s.mode)}>
            {t(s.key)}
          </button>
        {/each}
      </div>
    </div>
    {#if ledger.entries.length > 1 && filtersShown}
      <div class="filter-row" id="filterRow" role="group" aria-label={t('ledger.filter')}>
        <Select
          id="filterCountry"
          class="filter"
          label={t('ledger.filterCountry')}
          value={filter.country ?? ''}
          options={countryOptions}
          onchange={(v) => (filter = { ...filter, country: v || undefined })}
        />
        <Select
          id="filterYear"
          class="filter"
          label={t('ledger.filterYear')}
          value={filter.year ?? ''}
          options={yearOptions}
          onchange={(v) => (filter = { ...filter, year: v || undefined })}
        />
        <Select
          id="filterTier"
          class="filter"
          label={t('ledger.filterTier')}
          value={filter.tier ?? ''}
          options={tierOptions}
          onchange={(v) => (filter = { ...filter, tier: (v || undefined) as TierId | undefined })}
        />
      </div>
    {/if}
  </div>

  {#if memory && !narrowed}
    {@const memoryNote = memory.notes.trim()}
    <button type="button" class="notice memory" id="memoryNotice" onclick={() => focus(memory.id)}>
      <Icon name="calendar" size={20} />
      <span class="notice-text">
        <span class="notice-title">{t('ledger.thisMonth', { month: formatMonth(memory.date, locale()), city: memory.city })}</span>
        {#if memoryNote}
          <span class="notice-detail memory-note">{memoryNote.length > 110 ? `${memoryNote.slice(0, 110).trimEnd()}…` : memoryNote}</span>
        {/if}
      </span>
      <Icon name="chevronRight" class="notice-chevron" />
    </button>
  {/if}

  <div id="entriesList" class:dd-stagger={arriving}>
    {#if !ledger.entries.length}
      <EmptyState
        icon="map-pin"
        title={t('ledger.emptyTitle')}
        text={t('ledger.emptyHint')}
        action={t('ledger.addFirst')}
        onaction={() => ui.go('entry')}
      />
    {:else if !visible.length}
      <div class="empty-match">
        <p class="t-hint" id="noMatch">{filtering ? t('ledger.noMatchFilters') : t('ledger.noMatchHint')}</p>
        <button type="button" class="btn btn-muted" onclick={clearAll}>{filtering ? t('ledger.clearFilters') : t('ledger.clearSearch')}</button>
      </div>
    {:else}
      {#each groups as group (group.year ?? 'all')}
        {#if group.year}
          <h3 class="year-group" data-year={group.year}>
            <span class="year-group-year">{group.year}</span>
            <span class="year-group-meta"
              >{t('map.cities', { count: group.entries.length })}{group.average === null
                ? ''
                : ` · ${t('ledger.yearAverage', { score: group.average.toFixed(1) })}`}</span
            >
          </h3>
        {/if}
        {#each group.shown as entry (entry.id)}
          <EntryCard
            {entry}
            open={openIds.has(entry.id)}
            comparing={ui.compareIds.includes(entry.id)}
            ontoggle={() => toggle(entry.id)}
            onedit={() => ui.edit(entry)}
            ondelete={() => void remove(entry)}
            onshare={() => void share(entry)}
            oncompare={() => toggleCompare(entry)}
            onvisit={focus}
          />
        {/each}
      {/each}
      {#if visible.length > limit}
        <button type="button" class="btn btn-secondary show-more" id="showMore" onclick={() => (limit += PAGE)}>
          {t('ledger.showMore', { count: Math.min(PAGE, visible.length - limit) })}
        </button>
      {/if}
    {/if}
  </div>

  {#if compared.length}
    <!-- While the tray is up, a toast (the undo after a delete, say) sits above it. -->
    <div class="compare-tray" id="compareTray" use:liftToastAbove role="region" aria-label={t('compare.tray', { count: compared.length })}>
      <div class="tray-picks">
        {#each compared as e (e.id)}
          <span class="chip chip-tag tray-chip">
            {e.city}
            <button type="button" class="tray-remove" aria-label={t('compare.remove', { city: e.city })} onclick={() => ui.toggleCompare(e.id, COMPARE_MAX)}>
              <Icon name="x" size={14} />
            </button>
          </span>
        {/each}
      </div>
      {#if compared.length < 2}
        <p class="t-hint tray-hint">{t('compare.pickAnother')}</p>
      {/if}
      <div class="tray-actions btn-pair">
        <button type="button" class="btn btn-muted" onclick={() => (ui.compareIds = [])}>{t('compare.clear')}</button>
        <button type="button" class="btn btn-primary" id="btnCompare" disabled={compared.length < 2} onclick={() => (ui.compareOpen = true)}>
          {t('action.compare')}
        </button>
      </div>
    </div>
  {/if}
</div>

{#if ui.compareOpen && compared.length >= 2}
  <Sheet title={t('compare.title')} onclose={() => (ui.compareOpen = false)}>
    <CompareView entries={compared} config={ledger.config} onopen={focus} />
  </Sheet>
{/if}


<style>
  .show-more {
    display: block;
    width: 100%;
    margin-top: 1rem;
  }
  .memory {
    margin-bottom: 1.5rem;
  }
  .memory-note {
    font-family: var(--font-serif);
    font-style: italic;
  }
  .year-group {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    margin: 1.75rem 0 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--border-soft);
    font-weight: 400;
  }
  .year-group:first-child {
    margin-top: 0;
  }
  .year-group-year {
    font-family: var(--font-serif);
    font-style: italic;
    font-size: 1.25rem;
    color: var(--text-heading);
    font-variant-numeric: tabular-nums;
  }
  .year-group-meta {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.25em;
    text-transform: uppercase;
    color: var(--text-dim);
  }
  .compare-tray {
    position: sticky;
    bottom: calc(var(--inset-bottom) + 0.75rem);
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin-top: 1rem;
    padding: 0.75rem 1rem;
    background: var(--modal-bg);
    border: 1px solid rgba(var(--accent-amber-rgb), 0.3);
    border-radius: var(--radius);
    box-shadow: 0 12px 40px rgba(var(--shadow-rgb), calc(0.5 * var(--shadow-strength)));
  }
  .tray-picks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    flex: 1;
    min-width: 0;
  }
  .tray-chip {
    padding-right: 0.25rem;
  }
  .tray-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    background: none;
    border: none;
    color: var(--text-dim);
    cursor: pointer;
  }
  .tray-remove:hover {
    color: var(--text-heading);
  }
  .tray-hint {
    width: 100%;
    order: 3;
  }
  .tray-actions {
    gap: 0.5rem;
  }
  /* A phone: the picked cities, the hint, then the buttons across the full width. */
  @media (max-width: 480px) {
    .tray-picks {
      flex-basis: 100%;
    }
    .tray-hint {
      order: 1;
    }
    .tray-actions {
      order: 2;
      flex: 1 1 100%;
    }
  }
</style>
