// @vitest-environment happy-dom
//
// The dashboard's client component, mounted in a real React root: when it
// writes to the API while an admin edits a flag in the table, and what it
// renders on the server compared with the browser. Both only exist while
// React handles events and hydrates, so they cannot be tested on the pure
// functions alone.
import type { ReactElement } from 'react'

import { act, createElement } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { FeatureFlagDocument } from '../src/types/index.js'

import { parseRolloutInput } from '../src/views/rolloutInput.js'

// @payloadcms/ui's bundle imports CSS, which Vitest cannot load. The dashboard
// only reads the API and admin routes from it.
vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' }, serverURL: '' } }),
  useTheme: () => ({ theme: 'light' }),
}))

const { default: FeatureFlagsClient } = await import('../src/views/FeatureFlagsClient.js')

// React only flushes effects inside act() when this flag is set.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Patch = { body: Record<string, unknown>; url: string }

/** A stand-in for the REST API of the flags collection, holding one flag. */
const createApi = () => {
  const flag: FeatureFlagDocument = {
    id: 3,
    name: 'new-booking-flow',
    createdAt: '2026-12-13T11:56:00.000Z',
    enabled: true,
    rolloutPercentage: 50,
    updatedAt: '2026-12-13T11:56:00.000Z',
  }
  const patches: Patch[] = []
  // Set to hold PATCH requests back until the test lets them through.
  const held: Array<() => void> = []
  const api = {
    failWith: 0,
    flag,
    hold: false,
    /** Holds the requests that load the list back, like `hold` does for saves. */
    holdReads: false,
    patches,
    releaseNext: () => held.shift()?.(),
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') {
        if (api.holdReads) {
          await new Promise<void>((resolve) => held.push(resolve))
        }
        return new Response(JSON.stringify({ docs: [flag] }), { status: 200 })
      }
      patches.push({ body: JSON.parse(String(init.body)), url })
      if (api.hold) {
        await new Promise<void>((resolve) => held.push(resolve))
      }
      if (api.failWith) {
        return new Response('{}', { status: api.failWith, statusText: 'Server Error' })
      }
      Object.assign(flag, JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ doc: flag }), { status: 200 })
    }),
  )
  return api
}

/** Lets pending promises (the mocked fetch and what awaits it) settle. */
const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

let container: HTMLDivElement
let root: Root | undefined

const dashboard = (flags: FeatureFlagDocument[]): ReactElement =>
  createElement(FeatureFlagsClient, { canUpdate: true, collectionSlug: 'feature-flags', initialFlags: flags })

const mount = async (api: ReturnType<typeof createApi>) => {
  root = createRoot(container)
  await act(async () => {
    root!.render(dashboard([{ ...api.flag }]))
  })
  await settle()
}

const rolloutField = () => container.querySelector<HTMLInputElement>('input[aria-label^="Rollout percentage"]')!
const enabledBox = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!

/**
 * Replaces the field's text the way a key press does. React ignores a plain
 * `input.value = ...`, because it tracks the value through the same setter.
 */
const type = async (input: HTMLInputElement, text: string) => {
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
  await act(async () => {
    setValue.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const blur = async (input: HTMLInputElement) => {
  await act(async () => {
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
  await settle()
}

const press = async (input: HTMLInputElement, key: string) => {
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
  })
  await settle()
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  root = undefined
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Enabled checkbox of the dashboard', () => {
  // A screen reader lists every row's checkbox; without a name they are all
  // read as the same unnamed checkbox.
  test('is named after its flag', async () => {
    const api = createApi()
    await mount(api)

    const { name } = api.flag
    expect(container.querySelector(`input[type="checkbox"][aria-label="Enabled: ${name}"]`)).toBe(enabledBox())
  })
})

describe('Rollout % field of the dashboard', () => {
  test('typing 75 over 50 stores nothing until the field is left, then stores 75 once', async () => {
    const api = createApi()
    await mount(api)

    // The key presses of the report: End, Backspace, Backspace, 7, 5.
    for (const text of ['5', '', '7', '75']) {
      await type(rolloutField(), text)
      await settle()
    }
    expect(api.patches).toEqual([])
    expect(rolloutField().value).toBe('75')
    expect(rolloutField().disabled).toBe(false)

    await blur(rolloutField())

    expect(api.patches).toEqual([{ body: { rolloutPercentage: 75 }, url: '/api/feature-flags/3' }])
    expect(rolloutField().value).toBe('75')
  })

  test('Enter stores the value, and leaving the field afterwards does not store it again', async () => {
    const api = createApi()
    await mount(api)

    await type(rolloutField(), '20')
    await press(rolloutField(), 'Enter')
    await blur(rolloutField())

    expect(api.patches.map((patch) => patch.body)).toEqual([{ rolloutPercentage: 20 }])
  })

  test('leaving the field while the save started by Enter is running does not send it twice', async () => {
    const api = createApi()
    api.hold = true
    await mount(api)

    await type(rolloutField(), '20')
    await press(rolloutField(), 'Enter')
    expect(rolloutField().readOnly).toBe(true)
    expect(rolloutField().disabled).toBe(false)
    await blur(rolloutField())
    api.releaseNext()
    await settle()

    expect(api.patches).toHaveLength(1)
    expect(rolloutField().value).toBe('20')
    expect(rolloutField().readOnly).toBe(false)
  })

  test('Escape drops the edit', async () => {
    const api = createApi()
    await mount(api)

    await type(rolloutField(), '7')
    await press(rolloutField(), 'Escape')
    await blur(rolloutField())

    expect(api.patches).toEqual([])
    expect(rolloutField().value).toBe('50')
  })

  test('an emptied field stores nothing and shows the stored value again', async () => {
    const api = createApi()
    await mount(api)

    await type(rolloutField(), '')
    await blur(rolloutField())

    expect(api.patches).toEqual([])
    expect(rolloutField().value).toBe('50')
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  test('the unchanged value is not sent', async () => {
    const api = createApi()
    await mount(api)

    await type(rolloutField(), '5')
    await type(rolloutField(), '50')
    await blur(rolloutField())

    expect(api.patches).toEqual([])
  })

  test.each(['150', '-5', '12.5', 'abc', '1e2'])('%s is refused with a message and not stored', async (text) => {
    const api = createApi()
    await mount(api)

    await type(rolloutField(), text)
    await blur(rolloutField())

    expect(api.patches).toEqual([])
    // The text stays so it can be corrected, marked as invalid.
    expect(rolloutField().value).toBe(text)
    expect(rolloutField().matches('[aria-invalid="true"]')).toBe(true)
    const message = container.querySelector('[role="alert"]')
    expect(message?.textContent).toBe('Not saved. Enter a whole number from 0 to 100. Still 50%.')
    expect(message?.id).toBeTruthy()
    expect(rolloutField().matches(`[aria-describedby="${message?.id}"]`)).toBe(true)

    // Correcting it stores the new value and clears the message.
    await type(rolloutField(), '60')
    await blur(rolloutField())
    expect(api.patches.map((patch) => patch.body)).toEqual([{ rolloutPercentage: 60 }])
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  test('a failed save is reported and the field goes back to the stored value', async () => {
    const api = createApi()
    api.failWith = 500
    await mount(api)

    await type(rolloutField(), '75')
    await blur(rolloutField())

    expect(api.patches).toHaveLength(1)
    expect(rolloutField().value).toBe('50')
    expect(container.textContent).toContain('Not saved. Still 50%.')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Failed to update feature flag')
  })

  test('Enabled ticked while a percentage is being stored waits for that save and is not lost', async () => {
    const api = createApi()
    api.hold = true
    await mount(api)

    await type(rolloutField(), '75')
    await blur(rolloutField())
    expect(api.patches).toHaveLength(1)

    // The checkbox stays usable during the percentage's save.
    expect(enabledBox().disabled).toBe(false)
    await act(async () => {
      enabledBox().click()
    })
    await settle()
    expect(api.patches).toHaveLength(1)

    api.releaseNext()
    await settle()
    expect(api.patches.map((patch) => patch.body)).toEqual([{ rolloutPercentage: 75 }, { enabled: false }])

    api.releaseNext()
    await settle()
    expect(rolloutField().value).toBe('75')
    expect(enabledBox().checked).toBe(false)
  })
})

describe('the table while the list of flags is loaded again', () => {
  // The server read the list as this user, under the collection's access
  // rules, so the dashboard has no reason to ask for it again.
  test('with the flags the server rendered, no request is sent when the page opens', async () => {
    const api = createApi()
    await mount(api)

    expect(fetch).not.toHaveBeenCalled()
    expect(container.querySelector('table')?.getAttribute('aria-busy')).toBe('false')
    expect(rolloutField().value).toBe('50')
  })

  test('an empty list from the server is taken as the answer and not loaded again', async () => {
    const api = createApi()
    root = createRoot(container)
    await act(async () => {
      root!.render(dashboard([]))
    })
    await settle()

    expect(fetch).not.toHaveBeenCalled()
    expect(container.textContent).toContain('No feature flags yet')
    expect(api.patches).toEqual([])
  })

  test('Refresh keeps the table and a typed Rollout %', async () => {
    const api = createApi()
    await mount(api)
    await type(rolloutField(), '75')

    api.holdReads = true
    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Refresh'))!
    await act(async () => {
      refresh.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await settle()

    expect(container.querySelector('table')?.getAttribute('aria-busy')).toBe('true')
    expect(rolloutField().value).toBe('75')

    api.holdReads = false
    api.releaseNext()
    await settle()

    expect(container.querySelector('table')?.getAttribute('aria-busy')).toBe('false')
    expect(rolloutField().value).toBe('75')
  })

  test('Refresh loads the list again', async () => {
    const api = createApi()
    await mount(api)
    api.flag.rolloutPercentage = 20

    const refresh = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Refresh'))!
    await act(async () => {
      refresh.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await settle()

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/feature-flags?limit=1000&sort=name')
    expect(rolloutField().value).toBe('20')
  })

  // The server passes no list when it could not read the flags.
  test('without flags from the server the list is loaded when the page opens, and says so until the answer is there', async () => {
    const api = createApi()
    api.holdReads = true
    root = createRoot(container)
    await act(async () => {
      root!.render(createElement(FeatureFlagsClient, { canUpdate: true, collectionSlug: 'feature-flags' }))
    })
    await settle()
    expect(container.textContent).toContain('Loading feature flags...')

    api.holdReads = false
    api.releaseNext()
    await settle()
    expect(container.textContent).not.toContain('Loading feature flags...')
    expect(rolloutField().value).toBe('50')
  })
})

describe('parseRolloutInput', () => {
  test('reads whole numbers from 0 to 100', () => {
    expect(parseRolloutInput('0')).toEqual({ kind: 'value', value: 0 })
    expect(parseRolloutInput(' 75 ')).toEqual({ kind: 'value', value: 75 })
    expect(parseRolloutInput('100')).toEqual({ kind: 'value', value: 100 })
  })

  test('reports a blank text as empty, not as 0', () => {
    expect(parseRolloutInput('')).toEqual({ kind: 'empty' })
    expect(parseRolloutInput('   ')).toEqual({ kind: 'empty' })
  })

  test.each(['101', '150', '-5', '12.5', '12,5', 'abc', '1e2', '50%', '+5'])('refuses %s', (text) => {
    expect(parseRolloutInput(text)).toEqual({ kind: 'invalid' })
  })
})

describe('server render and hydration of the dashboard', () => {
  const originalTimeZone = process.env.TZ

  afterEach(() => {
    if (originalTimeZone === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = originalTimeZone
    }
  })

  test('a browser in another time zone than the server hydrates without a mismatch', async () => {
    const api = createApi()

    // Node reads TZ again whenever it is assigned, so one process can play
    // the server in UTC and then the browser in Tokyo (UTC+9, no DST).
    process.env.TZ = 'UTC'
    const html = renderToString(dashboard([{ ...api.flag }]))

    process.env.TZ = 'Asia/Tokyo'
    container.innerHTML = html
    const recoverableErrors: unknown[] = []
    await act(async () => {
      root = hydrateRoot(container, dashboard([{ ...api.flag }]), {
        onRecoverableError: (error) => recoverableErrors.push(error),
      })
    })
    await settle()

    expect(recoverableErrors).toEqual([])
    // The server cannot know the browser's zone, so its HTML states the time in UTC.
    expect(html).toContain('2026-12-13 11:56 UTC')
    // After hydration the time is shown in the browser's own zone: 20:56.
    const time = container.querySelector('time')
    expect(time?.getAttribute('datetime')).toBe('2026-12-13T11:56:00.000Z')
    expect(time?.textContent).toMatch(/\b0?8:56|20:56/)
    expect(time?.textContent).not.toContain('UTC')
  })
})
