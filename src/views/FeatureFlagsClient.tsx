'use client'
import type { ListViewClientProps } from 'payload'

import {
  useConfig,
  useTheme
} from '@payloadcms/ui'
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import type { FeatureFlagDocument, PayloadID } from '../types/index.js'

import { isPartialRollout } from '../utils/rollout.js'
import { DASHBOARD_FLAG_LIMIT } from './constants.js'
import { parseRolloutInput } from './rolloutInput.js'

// Simple debounce hook
function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value)

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value)
    }, delay)

    return () => {
      clearTimeout(handler)
    }
  }, [value, delay])

  return debouncedValue
}

interface FeatureFlagsClientProps {
  canUpdate?: boolean
  collectionSlug?: string // Configurable collection slug for URLs
  /**
   * The flags the server read for this user, under the collection's access
   * rules. When given, the dashboard starts with them and sends no request
   * until Refresh is pressed. When left out, it loads the list on mount.
   */
  initialFlags?: FeatureFlagDocument[]
  /**
   * Flags the user may read but not change, because their `update` rule is a
   * query that leaves these out. Their fields are disabled. A flag that is
   * not listed (for example one added after the page loaded) follows
   * `canUpdate`, and Payload still refuses a save the rule does not allow.
   */
  lockedFlagIds?: PayloadID[]
  /** Most flags to load when the list is fetched again in the browser. */
  maxFlags?: number
  /**
   * Whether a user who may not change flags gets a line saying so above the
   * table. Off when the host's admin panel has a read-only notice of its own
   * (the `enableReadOnlyNotice` plugin option).
   */
  showReadOnlyNotice?: boolean
}

type SortField = 'enabled' | 'name' | 'rolloutPercentage' | 'updatedAt'

/** Column header arrow: faded when the table is sorted by another column. */
const SortIcon = ({ direction, field, sortField }: { direction: 'asc' | 'desc'; field: SortField; sortField: SortField }) => {
  if (sortField !== field) {
    return <span style={{ opacity: 0.3 }}>⇅</span>
  }
  return <span>{direction === 'asc' ? '↑' : '↓'}</span>
}

const subscribeToNothing = () => () => {}

/**
 * False while React renders on the server and while it hydrates that HTML in
 * the browser, true from the first render after that. Text that depends on the
 * browser (its time zone, its locale) has to wait for this: during hydration
 * it must equal what the server sent, and the server knows neither.
 */
const useHydrated = (): boolean =>
  useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  )

/**
 * When a flag was last changed, in the reader's own locale and time zone.
 *
 * The server cannot produce that text: it formats with its own locale and time
 * zone, and React then reports a hydration mismatch in every browser set up
 * differently. So the server, and the browser while it hydrates, render the
 * time in UTC in a fixed format, and the local form replaces it afterwards.
 */
const LastUpdated = ({ value }: { value?: null | string }) => {
  const hydrated = useHydrated()
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) {
    return <>-</>
  }
  const iso = date.toISOString()
  return (
    <time dateTime={iso}>
      {hydrated
        ? `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`}
    </time>
  )
}

type RolloutInputProps = {
  canUpdate: boolean
  colors: { border: string; error: string; inputBg: string; text: string; textMuted: string }
  flagName: string
  /** Stores the percentage and resolves to whether that worked. */
  onCommit: (value: number) => Promise<boolean>
  /** The stored percentage. Null and undefined mean no gradual rollout, shown as 100. */
  value?: null | number
}

/**
 * The Rollout % field of one flag.
 *
 * What is typed stays in this component until the admin commits it by leaving
 * the field or pressing Enter, and only then is it stored. The flag is live
 * while it is being edited, so saving per keystroke would put it on every
 * in-between number: typing 75 over 50 passes through 5 and 7. Escape drops
 * the edit.
 *
 * A committed text that is not a whole number from 0 to 100 is not stored and
 * stays in the field with a message, so it can be corrected. An emptied field
 * goes back to the stored value. When the save fails, the field goes back to
 * the stored value as well and says so, because the number on screen has to be
 * the one visitors are getting.
 */
const RolloutInput = ({ canUpdate, colors, flagName, onCommit, value }: RolloutInputProps) => {
  // null while the field is not being edited: it then shows the stored value.
  const [draft, setDraft] = useState<null | string>(null)
  const [problem, setProblem] = useState<'' | 'invalid' | 'notSaved'>('')
  const [saving, setSaving] = useState(false)
  // Enter commits without moving focus, so a blur can follow while that save
  // is still running. The ref keeps it from sending the same value twice.
  const committing = useRef(false)
  const messageId = React.useId()

  const shown = value ?? 100

  const commit = async () => {
    if (draft === null || committing.current) {
      return
    }
    const parsed = parseRolloutInput(draft)
    if (parsed.kind === 'invalid') {
      setProblem('invalid')
      return
    }
    if (parsed.kind === 'empty' || parsed.value === shown) {
      setDraft(null)
      setProblem('')
      return
    }

    committing.current = true
    setSaving(true)
    setProblem('')
    const saved = await onCommit(parsed.value)
    committing.current = false
    setSaving(false)
    setDraft(null)
    setProblem(saved ? '' : 'notSaved')
  }

  return (
    <div style={{ alignItems: 'center', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
      <div style={{ alignItems: 'center', display: 'flex', gap: '0.25rem', justifyContent: 'center' }}>
        <input
          aria-busy={saving}
          aria-describedby={problem ? messageId : undefined}
          aria-invalid={problem === 'invalid'}
          aria-label={`Rollout percentage of ${flagName}`}
          disabled={!canUpdate}
          inputMode="numeric"
          onBlur={() => void commit()}
          onChange={(e) => {
            setDraft(e.target.value)
            setProblem('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              void commit()
            } else if (e.key === 'Escape') {
              setDraft(null)
              setProblem('')
            }
          }}
          // Read-only, not disabled, during the save: a disabled field drops
          // the focus, and the next key press would land nowhere.
          readOnly={saving}
          style={{
            backgroundColor: colors.inputBg,
            border: `1px solid ${problem === 'invalid' ? colors.error : colors.border}`,
            borderRadius: '0.25rem',
            color: colors.text,
            cursor: canUpdate ? 'text' : 'not-allowed',
            fontSize: '0.875rem',
            opacity: canUpdate ? 1 : 0.5,
            padding: '0.25rem 0.5rem',
            textAlign: 'center',
            width: '60px'
          }}
          type="text"
          value={draft ?? String(shown)}
        />
        <span style={{ color: colors.textMuted }}>%</span>
      </div>
      {problem && (
        <div
          id={messageId}
          // A refused value is announced here. A failed save is announced by
          // the error banner above the table, which carries the reason.
          role={problem === 'invalid' ? 'alert' : undefined}
          style={{ color: colors.error, fontSize: '0.75rem', lineHeight: 1.3, maxWidth: '11rem' }}
        >
          {problem === 'invalid'
            ? `Not saved. Enter a whole number from 0 to 100. Still ${shown}%.`
            : `Not saved. Still ${shown}%.`}
        </div>
      )}
    </div>
  )
}

const FeatureFlagsClientComponent = ({
  canUpdate = true,
  collectionSlug = 'feature-flags',
  initialFlags,
  lockedFlagIds,
  maxFlags = DASHBOARD_FLAG_LIMIT,
  showReadOnlyNotice = true
}: FeatureFlagsClientProps) => {
  const { config } = useConfig()
  const { theme } = useTheme()
  const [flags, setFlags] = useState<FeatureFlagDocument[]>(initialFlags ?? [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  // The flag whose Enabled checkbox is being saved.
  const [saving, setSaving] = useState<null | PayloadID>(null)
  // Per flag, the save that was started last. Payload writes the whole
  // document on an update, so two requests for one flag that overlap (Enabled
  // ticked while a new percentage is still being stored) could each write back
  // the other's old value. Each save therefore waits for the one before it.
  const saveQueues = useRef(new Map<PayloadID, Promise<unknown>>())
  const [successMessage, setSuccessMessage] = useState('')

  // Debounce search to reduce re-renders
  const debouncedSearch = useDebounce(search, 300)

  const fetchFlags = useCallback(async (signal?: AbortSignal) => {
    try {
      setLoading(true)
      setError('')

      // Same limit and order as the server render of this list (see
      // renderFeatureFlagsOverview), so that with more flags than the limit
      // both requests return the same ones.
      const limit = Math.min(DASHBOARD_FLAG_LIMIT, maxFlags)
      const response = await fetch(`${config.serverURL}${config.routes.api}/${collectionSlug}?limit=${limit}&sort=name`, {
        credentials: 'include',
        signal,
      })

      if (!response.ok) {
        throw new Error(`Failed to fetch feature flags: ${response.statusText}`)
      }

      const result = await response.json()

      // Extract docs array from Payload API response and filter out null/invalid entries
      const flagsArray = (result.docs || []).filter((flag: any) => flag && flag.id && flag.name)

      // Only update state if the component is still mounted (signal not aborted)
      if (!signal?.aborted) {
        setFlags(flagsArray as FeatureFlagDocument[])
      }
    } catch (err) {
      // Don't show error if request was aborted (component unmounting)
      if (err instanceof Error && err.name === 'AbortError') {
        return
      }
      console.error('Error fetching feature flags:', err)
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Failed to fetch feature flags')
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false)
      }
    }
  }, [config.serverURL, config.routes.api, collectionSlug, maxFlags])

  // The server's list is already what the API would return to this user, so
  // asking again on mount would only repeat the request. The list is loaded
  // here when the server sent none, which is when it could not read the flags.
  const hasServerList = initialFlags !== undefined
  useEffect(() => {
    if (hasServerList) {
      return
    }

    const abortController = new AbortController()
    void fetchFlags(abortController.signal)

    return () => {
      abortController.abort()
    }
  }, [fetchFlags, hasServerList])

  /** Sends one change to the API and resolves to whether it was stored. */
  const sendUpdate = useCallback(async (flagId: PayloadID, updates: Partial<FeatureFlagDocument>): Promise<boolean> => {
    setSuccessMessage('')

    try {
      const response = await fetch(`${config.serverURL}${config.routes.api}/${collectionSlug}/${flagId}`, {
        body: JSON.stringify(updates),
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        method: 'PATCH',
      })

      if (!response.ok) {
        if (response.status === 403) {
          throw new Error('Access denied: You do not have permission to update this feature flag')
        }
        if (response.status === 401) {
          throw new Error('Authentication required: Please log in again')
        }
        throw new Error(`Failed to update feature flag: ${response.statusText}`)
      }

      const updatedFlag = await response.json()

      // Update local state - merge only the specific updates we sent
      setFlags(prev => prev.map(flag =>
        flag.id === flagId ? { ...flag, ...updates, updatedAt: updatedFlag.updatedAt || new Date().toISOString() } : flag
      ))

      // An error banner left by an earlier save is cleared here and not when
      // the request starts. The banner sits above the table, so removing it
      // moves every row up, and a save often starts from the very click that
      // is aimed at another control in the table (the Rollout % field stores
      // its value when it loses focus). Moving the rows between that click's
      // mouse-down and mouse-up would make the browser drop the click.
      setError('')
      setSuccessMessage('✓ Saved')
      setTimeout(() => setSuccessMessage(''), 2000)
      return true
    } catch (err) {
      console.error('Error updating feature flag:', err)
      setError(err instanceof Error ? err.message : 'Failed to update feature flag')
      setTimeout(() => setError(''), 5000)
      return false
    }
  }, [config.serverURL, config.routes.api, collectionSlug])

  const lockedIds = useMemo(() => new Set((lockedFlagIds ?? []).map(String)), [lockedFlagIds])
  const canUpdateFlag = useCallback(
    (flagId: PayloadID) => canUpdate && !lockedIds.has(String(flagId)),
    [canUpdate, lockedIds],
  )

  const updateFlag = useCallback((flagId: PayloadID, updates: Partial<FeatureFlagDocument>): Promise<boolean> => {
    // Security check: Don't allow updates if user doesn't have permission
    if (!canUpdateFlag(flagId)) {
      setError('You do not have permission to update feature flags')
      setTimeout(() => setError(''), 5000)
      return Promise.resolve(false)
    }

    // sendUpdate never rejects, so one failed save does not block the next.
    const previous = saveQueues.current.get(flagId) ?? Promise.resolve()
    const save = previous.then(() => sendUpdate(flagId, updates))
    saveQueues.current.set(flagId, save)
    return save
  }, [canUpdateFlag, sendUpdate])

  const handleSort = useCallback((field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }, [sortField])

  const filteredAndSortedFlags = useMemo(() => {
    // Filter out null/undefined entries first
    let filtered = flags.filter(flag => flag && flag.name)

    // Filter by debounced search
    if (debouncedSearch) {
      const searchLower = debouncedSearch.toLowerCase()
      filtered = filtered.filter(flag =>
        flag.name?.toLowerCase().includes(searchLower) ||
        flag.description?.toLowerCase().includes(searchLower) ||
        flag.tags?.some(t => t.tag?.toLowerCase().includes(searchLower))
      )
    }

    // Sort
    filtered.sort((a, b) => {
      let aVal: any = a[sortField]
      let bVal: any = b[sortField]

      if (sortField === 'updatedAt') {
        aVal = new Date(aVal || 0).getTime()
        bVal = new Date(bVal || 0).getTime()
      }

      if (aVal < bVal) {return sortDirection === 'asc' ? -1 : 1}
      if (aVal > bVal) {return sortDirection === 'asc' ? 1 : -1}
      return 0
    })

    return filtered
  }, [flags, debouncedSearch, sortField, sortDirection])


  // The colours are CSS variables of the admin panel, so they follow its
  // light and dark theme. Each name has to be one that @payloadcms/ui declares
  // (dist/scss/colors.scss and app.scss): a reference to an unknown variable
  // makes the declaration invalid, and the element then takes the inherited
  // colour without any error. dev/dashboard-styles.spec.ts checks the names.
  //
  // Payload has four scales, `elevation` (greys), `success`, `warning` and
  // `error`, in steps of 50. There is no "info" scale: `success` is Payload's
  // blue and is what its own informational banners use. In the dark theme the
  // steps swap ends, so in both themes a low step (100) is a faint tint of
  // the page background and a high one (800) is readable text on that tint.
  // A tinted background is therefore a lower step, as in Payload's toasts
  // (background 100, border 250, text 800), and needs no transparency.
  const styles = {
    border: 'var(--theme-elevation-150)',
    error: 'var(--theme-error-500)',
    errorBg: 'var(--theme-error-100)',
    errorBorder: 'var(--theme-error-250)',
    errorText: 'var(--theme-error-800)',
    headerBg: 'var(--theme-elevation-100)',
    inputBg: 'var(--theme-elevation-0)',
    inputBorder: 'var(--theme-elevation-250)',
    link: 'var(--theme-success-600)',
    noticeBg: 'var(--theme-success-100)',
    noticeBorder: 'var(--theme-success-250)',
    noticeText: 'var(--theme-success-800)',
    primary: 'var(--theme-success-500)',
    surface: 'var(--theme-elevation-50)',
    surfaceHover: 'var(--theme-elevation-100)',
    text: 'var(--theme-text)',
    textMuted: 'var(--theme-elevation-600)',
    warning: 'var(--theme-warning-500)',
  }

  return (
    <>
    {/* Payload's list view sits 5px lower on screens up to 1024px wide (its
        `.collection-list` rule). An inline style cannot hold a media query,
        so this one rule is a style element. */}
    <style>{'@media (max-width: 1024px) { .feature-flags-dashboard { margin-top: 5px } }'}</style>
    <div
      className="feature-flags-dashboard"
      style={{
        maxWidth: '100%',
        // No padding above the heading: Payload's list view has none either,
        // so the heading stands at the same height as the headings of the
        // collection lists, both as a page of its own and as the list view of
        // the flags collection. The side padding is the admin panel's own
        // gutter, so the page lines up with the header and breadcrumb above it
        // at every screen width.
        padding: '0 var(--gutter-h, 2rem) 2rem'
      }}
    >
      {/* Header */}
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{
          color: styles.text,
          fontSize: '2rem',
          fontWeight: '700',
          margin: '0 0 0.5rem 0'
        }}>
          Feature Flags
        </h1>
        <p style={{
          color: styles.textMuted,
          fontSize: '1rem',
          margin: '0 0 1rem 0'
        }}>
          Manage all feature flags in a spreadsheet view with inline editing capabilities
        </p>
        {!canUpdate && showReadOnlyNotice && (
          <div
            role="alert"
            style={{
              backgroundColor: styles.noticeBg,
              border: `1px solid ${styles.noticeBorder}`,
              borderRadius: '0.5rem',
              color: styles.noticeText,
              fontSize: '0.875rem',
              marginBottom: '1rem',
              padding: '0.75rem 1rem'
            }}
          >
            Your account can view feature flags but cannot change them.
          </div>
        )}
      </div>

      {/* The table stays on the page while the list is loaded again after
          Refresh. Replacing it by a loading text would unmount its fields: a
          Rollout % that is being typed would be dropped without being saved. */}
        <>
          {/* Success/Error Messages */}
          {successMessage && (
            <div style={{
              backgroundColor: styles.primary,
              borderRadius: '0.5rem',
              boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
              color: 'white',
              padding: '0.75rem 1.5rem',
              position: 'fixed',
              right: '20px',
              top: '20px',
              zIndex: 1000,
            }}>
              {successMessage}
            </div>
          )}

          {error && (
            <div
              role="alert"
              style={{
                backgroundColor: styles.errorBg,
                border: `1px solid ${styles.errorBorder}`,
                borderRadius: '0.5rem',
                color: styles.errorText,
                marginBottom: '1rem',
                padding: '1rem'
              }}
            >
              <strong>Error:</strong> {error}
            </div>
          )}

      {/* Controls */}
      <div style={{
        alignItems: 'center',
        display: 'flex',
        gap: '1rem',
        justifyContent: 'space-between',
        marginBottom: '2rem'
      }}>
        <input
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search flags by name, description, or tags..."
          style={{
            backgroundColor: styles.inputBg,
            border: `1px solid ${styles.inputBorder}`,
            borderRadius: '0.5rem',
            color: styles.text,
            fontSize: '0.875rem',
            padding: '0.5rem 1rem',
            width: '300px'
          }}
          type="text"
          value={search}
        />

        <div style={{ alignItems: 'center', display: 'flex', gap: '1rem' }}>
          <div aria-live="polite" style={{ color: styles.textMuted, fontSize: '0.875rem' }}>
            {loading && flags.length > 0 ? 'Loading… ' : ''}
            {filteredAndSortedFlags.length} of {flags.filter(f => f && f.name).length} flags
          </div>
          <button
            disabled={loading}
            onClick={() => fetchFlags()}
            style={{
              backgroundColor: styles.surface,
              border: `1px solid ${styles.inputBorder}`,
              borderRadius: '0.5rem',
              color: styles.text,
              cursor: 'pointer',
              fontSize: '0.875rem',
              padding: '0.5rem 1rem'
            }}
          >
            <span aria-hidden="true">🔄</span> Refresh
          </button>
        </div>
      </div>

      {/* Spreadsheet Table */}
      <div style={{
        backgroundColor: styles.surface,
        border: `1px solid ${styles.border}`,
        borderRadius: '0.75rem',
        marginBottom: '2rem',
        overflow: 'hidden'
      }}>
        <div style={{ overflowX: 'auto' }}>
          <table aria-busy={loading} style={{
            borderCollapse: 'collapse',
            fontSize: '0.875rem',
            width: '100%'
          }}>
            <thead>
              <tr style={{ backgroundColor: styles.headerBg }}>
                <th style={{
                  backgroundColor: styles.headerBg,
                  borderBottom: `1px solid ${styles.border}`,
                  color: styles.text,
                  fontWeight: '600',
                  left: 0,
                  minWidth: '50px',
                  padding: '0.75rem 1rem',
                  position: 'sticky',
                  textAlign: 'left'
                }}>
                  Status
                </th>
                <th
                  onClick={() => handleSort('name')}
                  style={{
                    borderBottom: `1px solid ${styles.border}`,
                    color: styles.text,
                    cursor: 'pointer',
                    fontWeight: '600',
                    minWidth: '200px',
                    padding: '0.75rem 1rem',
                    textAlign: 'left',
                    userSelect: 'none'
                  }}
                >
                  Name <SortIcon direction={sortDirection} field="name" sortField={sortField} />
                </th>
                <th style={{
                  borderBottom: `1px solid ${styles.border}`,
                  color: styles.text,
                  fontWeight: '600',
                  minWidth: '300px',
                  padding: '0.75rem 1rem',
                  textAlign: 'left'
                }}>
                  Description
                </th>
                <th
                  onClick={() => handleSort('enabled')}
                  style={{
                    borderBottom: `1px solid ${styles.border}`,
                    color: styles.text,
                    cursor: 'pointer',
                    fontWeight: '600',
                    minWidth: '80px',
                    padding: '0.75rem 1rem',
                    textAlign: 'center',
                    userSelect: 'none'
                  }}
                >
                  Enabled <SortIcon direction={sortDirection} field="enabled" sortField={sortField} />
                </th>
                <th
                  onClick={() => handleSort('rolloutPercentage')}
                  style={{
                    borderBottom: `1px solid ${styles.border}`,
                    color: styles.text,
                    cursor: 'pointer',
                    fontWeight: '600',
                    minWidth: '120px',
                    padding: '0.75rem 1rem',
                    textAlign: 'center',
                    userSelect: 'none'
                  }}
                >
                  Rollout % <SortIcon direction={sortDirection} field="rolloutPercentage" sortField={sortField} />
                </th>
                <th style={{
                  borderBottom: `1px solid ${styles.border}`,
                  color: styles.text,
                  fontWeight: '600',
                  minWidth: '100px',
                  padding: '0.75rem 1rem',
                  textAlign: 'center'
                }}>
                  Variants
                </th>
                <th style={{
                  borderBottom: `1px solid ${styles.border}`,
                  color: styles.text,
                  fontWeight: '600',
                  minWidth: '150px',
                  padding: '0.75rem 1rem',
                  textAlign: 'left'
                }}>
                  Tags
                </th>
                <th
                  onClick={() => handleSort('updatedAt')}
                  style={{
                    borderBottom: `1px solid ${styles.border}`,
                    color: styles.text,
                    cursor: 'pointer',
                    fontWeight: '600',
                    minWidth: '150px',
                    padding: '0.75rem 1rem',
                    textAlign: 'left',
                    userSelect: 'none'
                  }}
                >
                  Last Updated <SortIcon direction={sortDirection} field="updatedAt" sortField={sortField} />
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedFlags.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{
                    color: styles.textMuted,
                    padding: '2rem',
                    textAlign: 'center'
                  }}>
                    {loading
                      ? 'Loading feature flags...'
                      : debouncedSearch ? 'No flags match your search' : 'No feature flags yet'}
                  </td>
                </tr>
              ) : (
                filteredAndSortedFlags.map(flag => (
                  <tr key={flag.id} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = styles.surfaceHover}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = ''}
                  style={{
                    borderBottom: `1px solid ${styles.border}`,
                    transition: 'background-color 0.15s',
                  }}
                  >
                    <td style={{
                      backgroundColor: 'inherit',
                      left: 0,
                      padding: '0.75rem 1rem',
                      position: 'sticky'
                    }}>
                      <div style={{
                        backgroundColor: flag.enabled ?
                          (isPartialRollout(flag.rolloutPercentage) ? styles.warning : styles.primary)
                          : styles.error,
                        borderRadius: '50%',
                        height: '8px',
                        width: '8px'
                      }} />
                    </td>
                    <td style={{
                      color: styles.text,
                      fontWeight: '500',
                      padding: '0.75rem 1rem'
                    }}>
                      <a
                        href={`${config.routes.admin}/collections/${collectionSlug}/${flag.id}`}
                        onMouseEnter={(e) => e.currentTarget.style.textDecoration = 'underline'}
                        onMouseLeave={(e) => e.currentTarget.style.textDecoration = 'none'}
                        style={{
                          color: styles.link,
                          cursor: 'pointer',
                          textDecoration: 'none'
                        }}
                      >
                        {flag.name}
                      </a>
                    </td>
                    <td style={{
                      color: styles.textMuted,
                      padding: '0.75rem 1rem'
                    }}>
                      {flag.description || '-'}
                    </td>
                    <td style={{
                      padding: '0.75rem 1rem',
                      textAlign: 'center'
                    }}>
                      <input
                        // Names each row's checkbox after its flag, as the
                        // Rollout field next to it is, so a screen reader can
                        // tell the rows apart.
                        aria-label={`Enabled: ${flag.name}`}
                        checked={flag.enabled}
                        disabled={!canUpdateFlag(flag.id) || saving === flag.id}
                        onChange={(e) => {
                          setSaving(flag.id)
                          void updateFlag(flag.id, { enabled: e.target.checked }).finally(() => {
                            setSaving((current) => (current === flag.id ? null : current))
                          })
                        }}
                        style={{
                          accentColor: styles.primary,
                          cursor: (!canUpdateFlag(flag.id) || saving === flag.id) ? 'not-allowed' : 'pointer',
                          height: '18px',
                          opacity: canUpdateFlag(flag.id) ? 1 : 0.6,
                          width: '18px'
                        }}
                        type="checkbox"
                      />
                    </td>
                    <td style={{
                      padding: '0.75rem 1rem',
                      textAlign: 'center'
                    }}>
                      <RolloutInput
                        canUpdate={canUpdateFlag(flag.id)}
                        colors={{
                          border: styles.inputBorder,
                          error: styles.error,
                          inputBg: styles.inputBg,
                          text: styles.text,
                          textMuted: styles.textMuted,
                        }}
                        flagName={flag.name}
                        onCommit={(value) => updateFlag(flag.id, { rolloutPercentage: value })}
                        value={flag.rolloutPercentage}
                      />
                    </td>
                    <td style={{
                      color: styles.textMuted,
                      padding: '0.75rem 1rem',
                      textAlign: 'center'
                    }}>
                      {flag.variants && flag.variants.length > 0 ? (
                        <span style={{
                          backgroundColor: styles.surface,
                          borderRadius: '0.25rem',
                          fontSize: '0.75rem',
                          padding: '0.25rem 0.5rem'
                        }}>
                          {flag.variants.length} variants
                        </span>
                      ) : '-'}
                    </td>
                    <td style={{
                      padding: '0.75rem 1rem'
                    }}>
                      {flag.tags && flag.tags.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                          {flag.tags.map((t, i) => (
                            <span key={i} style={{
                              backgroundColor: styles.noticeBg,
                              borderRadius: '0.25rem',
                              color: styles.noticeText,
                              fontSize: '0.75rem',
                              padding: '0.125rem 0.5rem'
                            }}>
                              {t.tag}
                            </span>
                          ))}
                        </div>
                      ) : '-'}
                    </td>
                    <td style={{
                      color: styles.textMuted,
                      fontSize: '0.75rem',
                      padding: '0.75rem 1rem'
                    }}>
                      <LastUpdated value={flag.updatedAt} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Summary Stats */}
      <div style={{
        color: styles.textMuted,
        display: 'flex',
        fontSize: '0.875rem',
        gap: '2rem',
        marginTop: '2rem'
      }}>
        <div>
          <span style={{ fontWeight: '600' }}>Total:</span> {flags.filter(f => f && f.name).length} flags
        </div>
        <div>
          <span style={{ fontWeight: '600' }}>Enabled:</span> {flags.filter(f => f && f.enabled).length}
        </div>
        <div>
          <span style={{ fontWeight: '600' }}>Disabled:</span> {flags.filter(f => f && !f.enabled).length}
        </div>
        <div>
          <span style={{ fontWeight: '600' }}>Rolling out:</span> {flags.filter(f => f && f.enabled && isPartialRollout(f.rolloutPercentage)).length}
        </div>
        <div>
          <span style={{ fontWeight: '600' }}>A/B Tests:</span> {flags.filter(f => f && f.variants && f.variants.length > 0).length}
        </div>
      </div>
        </>
    </div>
    </>
  )
}

const FeatureFlagsClient = memo(FeatureFlagsClientComponent)
export default FeatureFlagsClient
