import { afterEach, describe, expect, it, vi } from 'vitest'
import { replaceUnknownRelease, useFilterStore } from './filterStore'

describe('setFrameworkPage', () => {
  it('drops the previous framework release comparison when switching framework', () => {
    const store = useFilterStore.getState()
    store.showComparison('mscp', 'a', 'b')
    useFilterStore.getState().setCompareSearch('access')
    useFilterStore.getState().setFrameworkPage(null, null)
    useFilterStore.getState().setFrameworkPage('asd_ism', null)

    expect(useFilterStore.getState()).toMatchObject({
      framework: 'asd_ism',
      frameworkTab: null,
      compareFrom: null,
      compareTo: null,
      compareSearch: '',
    })
  })

  it('resets the facet filters and the page when switching framework, keeping search, automation and sources', () => {
    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.setState({
      sections: new Set(['s']),
      versions: new Set(['v']),
      benchmarks: new Set(['b']),
      tags: new Set(['t']),
      linked: new Set(['asd_ism']),
      sources: new Set(['mscp']),
      search: 'audit',
      automatable: 'manual',
      page: 3,
    })
    useFilterStore.getState().setFrameworkPage('asd_ism', 'rules')

    const state = useFilterStore.getState()
    expect([state.sections.size, state.versions.size, state.benchmarks.size, state.tags.size, state.linked.size]).toEqual([0, 0, 0, 0, 0])
    expect(state.page).toBe(1)
    expect(state.search).toBe('audit')
    expect(state.automatable).toBe('manual')
    expect([...state.sources]).toEqual(['mscp'])
  })

  it('keeps the facet filters when only the tab changes', () => {
    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.setState({ linked: new Set(['asd_ism']), page: 2 })
    useFilterStore.getState().setFrameworkPage('mscp', 'coverage')

    expect([...useFilterStore.getState().linked]).toEqual(['asd_ism'])
  })

  it('keeps the comparison when only the tab changes on the same framework', () => {
    useFilterStore.getState().showComparison('mscp', 'a', 'b')
    useFilterStore.getState().setFrameworkPage('mscp', 'releases')

    expect(useFilterStore.getState()).toMatchObject({ framework: 'mscp', compareFrom: 'a', compareTo: 'b' })
  })
})

describe('clear', () => {
  it('keeps the hidden sources while a framework page scopes them', () => {
    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.setState({ sources: new Set(['mscp']), search: 'audit' })
    useFilterStore.getState().clear()

    expect(useFilterStore.getState().search).toBe('')
    expect([...useFilterStore.getState().sources]).toEqual(['mscp'])
  })

  it('clears sources on the all-rules page, where they are a visible filter', () => {
    useFilterStore.getState().setFrameworkPage('all', 'rules')
    useFilterStore.setState({ sources: new Set(['mscp']) })
    useFilterStore.getState().clear()

    expect(useFilterStore.getState().sources.size).toBe(0)
  })
})

describe('release', () => {
  it('resets to the current release on entering a framework Rules sub-tab', () => {
    const store = useFilterStore.getState()
    store.setFrameworkPage('mscp', 'rules')
    useFilterStore.getState().setRelease('release_27.0')
    expect(useFilterStore.getState().release).toBe('release_27.0')

    useFilterStore.getState().setFrameworkPage('mscp', 'coverage')
    expect(useFilterStore.getState().release).toBeNull()

    useFilterStore.getState().setRelease('release_27.0')
    useFilterStore.getState().setFrameworkPage('asd_ism', 'rules')
    expect(useFilterStore.getState().release).toBeNull()

    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.getState().setRelease('release_27.0')
    useFilterStore.getState().setFrameworkPage(null, null)
    expect(useFilterStore.getState().release).toBeNull()
  })

  it('resets on leaving the Frameworks view and keeps it when the view stays', () => {
    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.getState().setRelease('release_27.0')
    useFilterStore.getState().setView('frameworks')
    expect(useFilterStore.getState().release).toBe('release_27.0')

    useFilterStore.getState().setView('licences')
    expect(useFilterStore.getState().release).toBeNull()
  })

  it('drops an unknown release from the store', () => {
    useFilterStore.getState().setFrameworkPage('mscp', 'rules')
    useFilterStore.getState().setRelease('nonsense')
    replaceUnknownRelease()
    expect(useFilterStore.getState().release).toBeNull()
  })
})

describe('page size', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  async function loadStoreInBrowserLike(search: string, storedSize: string | null) {
    const storage = new Map<string, string>(storedSize === null ? [] : [['intune-toolkit:page-size', storedSize]])
    vi.stubGlobal('window', {
      location: { search, pathname: '/frameworks', hash: '' },
      history: { state: null, pushState: () => undefined, replaceState: () => undefined },
      addEventListener: () => undefined,
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    })
    vi.resetModules()
    return { ...(await import('./filterStore')), storage }
  }

  it('comes from storage even when the URL names one', async () => {
    const { useFilterStore: store } = await loadStoreInBrowserLike('?size=200', '25')
    expect(store.getState().size).toBe(25)
  })

  it('is the default when nothing is stored and the URL names one', async () => {
    const { useFilterStore: store } = await loadStoreInBrowserLike('?size=200', null)
    expect(store.getState().size).toBe(50)
  })

  it('is stored when set', async () => {
    const { useFilterStore: store, storage } = await loadStoreInBrowserLike('', null)
    store.getState().setSize(100)
    expect(storage.get('intune-toolkit:page-size')).toBe('100')
  })
})
