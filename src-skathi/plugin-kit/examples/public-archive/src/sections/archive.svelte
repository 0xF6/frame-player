<script>
  import { player, t, toast } from '@frameplayer/plugin';

  const ARCHIVE = 'http://localhost:47812';
  const GENRES = ['Drama', 'Comedy', 'Mystery', 'Adventure', 'Documentary'];

  let tab = $state('all');
  let words = $state('');
  let genre = $state('');
  let films = $state.raw([]);
  let total = $state(0);
  let loading = $state(false);
  let failed = $state(false);
  let open = $state.raw(null);
  let kept = $state.raw([]);

  const isKept = $derived(open && kept.some((f) => f.id === open.id));

  async function ask(path, method = 'GET') {
    const answer = await fetch(ARCHIVE + path, { method });
    if (!answer.ok) throw new Error(`${answer.status} ${path}`);
    return answer.json();
  }

  let asked = 0;
  async function load(from) {
    const mine = ++asked;
    loading = true;
    failed = false;
    try {
      const page = await ask(`/films?q=${encodeURIComponent(words.trim())}&genre=${genre}&from=${from}`);
      if (mine !== asked) return;
      total = page.total;
      films = from ? [...films, ...page.films] : page.films;
    } catch {
      failed = true;
    } finally {
      if (mine === asked) loading = false;
    }
  }

  const list = async () => void (kept = (await ask('/list')).films);

  async function keep() {
    const on = !isKept;
    await ask(`/list/${open.id}`, on ? 'PUT' : 'DELETE');
    await list();
    void toast(on ? t('kept', { title: open.title }) : t('let_go', { title: open.title }));
  }

  // The words and the genre are read here, so the list is asked for again when either changes.
  $effect(() => {
    void [words, genre];
    const timer = setTimeout(() => load(0), 150);
    return () => clearTimeout(timer);
  });
  $effect(() => void list());
</script>

{#snippet cards(of)}
  {#each of as film (film.id)}
    <fp-card title={film.title} subtitle={String(film.year)} image={ARCHIVE + film.art} onpress={() => (open = film)} />
  {/each}
{/snippet}

{#if open}
  <fp-detail
    title={open.title}
    facts={[String(open.year), open.genre, t('minutes', { minutes: open.minutes })]}
    text={open.about}
    image={ARCHIVE + open.art}
    back={t('back')}
    onback={() => (open = null)}
  >
    <fp-row gap="s">
      <fp-button kind="primary" icon="play" onpress={() => player.open({ key: open.id, title: open.title, url: `${ARCHIVE}/stream/${open.id}.mp4` })}>{t('play')}</fp-button>
      <fp-button icon={isKept ? 'check' : 'plus'} onpress={keep}>{isKept ? t('in_list') : t('to_list')}</fp-button>
    </fp-row>
    <fp-divider />
    <fp-text tone="faint" size="s">{t('rights')}</fp-text>
    <fp-image src={ARCHIVE + open.art} alt={t('poster')} shape="wide" size="l" />
  </fp-detail>
{:else}
  <fp-tabs label={t('parts')} value={tab} choices={[{ value: 'all', label: t('all') }, { value: 'list', label: t('my_list') }]} onchange={(e) => (tab = e.value)}>
    {#if tab === 'all'}
      <fp-row align="end">
        <fp-input label={t('search')} value={words} kind="search" oninput={(e) => (words = e.value)} />
        <fp-select label={t('genre')} value={genre} choices={[{ value: '', label: t('any') }, ...GENRES.map((g) => ({ value: g, label: t(`genre.${g}`) }))]} onchange={(e) => (genre = e.value)} />
      </fp-row>
      {#if failed}
        <fp-message kind="error" title={t('failed')}><fp-button icon="refresh" onpress={() => load(0)}>{t('again')}</fp-button></fp-message>
      {:else if !loading && films.length === 0}
        <fp-message icon="search" title={t('nothing')} />
      {:else}
        <fp-grid label={t('all')} busy={loading} onend={() => films.length < total && load(films.length)}>{@render cards(films)}</fp-grid>
      {/if}
    {:else if kept.length}
      <fp-grid label={t('my_list')}>{@render cards(kept)}</fp-grid>
    {:else}
      <fp-message icon="pin" title={t('list_empty')} text={t('list_empty_text')} />
    {/if}
  </fp-tabs>
{/if}
