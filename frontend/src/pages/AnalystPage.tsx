import { useEffect, useRef, useState } from 'react'
import {
  addToDashboard,
  askAIAnalyst,
  getDefaultDashboard,
  getProviders,
  getSchema,
  listDatasets,
} from '../services/api'
import {
  generateFollowUpSuggestions,
  getSuggestionsForDataset,
} from '../services/suggestionService'
import type {
  AIAnalyzeResponse,
  ColumnMeta,
  DatasetListItem,
  LLMProviderInfo,
  SuggestionCategoryItem,
} from '../types'
import ChartCard from '../components/ChartCard'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content?: string
  response?: AIAnalyzeResponse
  followUps?: string[]
  timestamp: string
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number') {
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  return String(v)
}

function exportToCsv(filename: string, rows: Record<string, unknown>[], columns: string[]) {
  if (!rows || rows.length === 0) return
  const cols = columns && columns.length > 0 ? columns : Object.keys(rows[0])
  const header = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')
  const lines = rows.map((r) =>
    cols
      .map((c) => {
        const v = r[c]
        if (v === null || v === undefined) return '""'
        return `"${String(v).replace(/"/g, '""')}"`
      })
      .join(',')
  )
  const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent([header, ...lines].join('\n'))
  const link = document.createElement('a')
  link.setAttribute('href', csvContent)
  link.setAttribute('download', `${filename.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fallback below */
  }
  const textArea = document.createElement('textarea')
  textArea.value = text
  textArea.style.position = 'fixed'
  textArea.style.left = '-9999px'
  document.body.appendChild(textArea)
  textArea.focus()
  textArea.select()
  try {
    const ok = document.execCommand('copy')
    document.body.removeChild(textArea)
    return ok
  } catch {
    document.body.removeChild(textArea)
    return false
  }
}

export default function AnalystPage() {
  const [datasets, setDatasets] = useState<DatasetListItem[]>([])
  const [datasetId, setDatasetId] = useState('')
  const [columns, setColumns] = useState<ColumnMeta[]>([])
  const [question, setQuestion] = useState('')
  const [conversationId, setConversationId] = useState<string | undefined>(undefined)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [categories, setCategories] = useState<SuggestionCategoryItem[]>([])
  const [loadingSuggestions, setLoadingSuggestions] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [useFallback, setUseFallback] = useState(false)
  const [showPlanFor, setShowPlanFor] = useState<string | null>(null)
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [viewModes, setViewModes] = useState<Record<string, 'split' | 'chart' | 'table'>>({})
  const [showSettings, setShowSettings] = useState(false)

  // Multi-provider state (Ollama default in Analytics UI)
  const [providers, setProviders] = useState<LLMProviderInfo[]>([])
  const [selectedProvider, setSelectedProvider] = useState<string>('ollama')
  const [selectedModel, setSelectedModel] = useState<string>('llama3.2')

  const chatEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Load available LLM providers and datasets on mount
  useEffect(() => {
    getProviders()
      .then((data) => {
        setProviders(data.providers || [])
        // Set Ollama as default provider in UI
        const ollamaP = data.providers?.find((p) => p.id === 'ollama')
        if (ollamaP) {
          setSelectedProvider('ollama')
          setSelectedModel(ollamaP.default_model || 'llama3.2')
        } else if (data.active_provider) {
          setSelectedProvider(data.active_provider)
          const activeP = data.providers?.find((p) => p.id === data.active_provider)
          if (activeP) {
            setSelectedModel(activeP.default_model)
          }
        }
      })
      .catch((err) => {
        console.warn('Could not fetch LLM providers:', err)
      })

    listDatasets()
      .then((r) => {
        const dsList = r.datasets || []
        setDatasets(dsList)
        if (dsList.length > 0 && !datasetId) {
          setDatasetId(dsList[0].dataset_id)
        }
      })
      .catch((err) => {
        console.warn('Could not fetch datasets:', err)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // When datasetId changes, load schema and generate dynamic suggestions
  useEffect(() => {
    if (!datasetId) {
      setCategories([])
      setColumns([])
      setMessages([])
      setConversationId(undefined)
      return
    }

    let isMounted = true
    setLoadingSuggestions(true)
    setError(null)
    setMessages([])
    setConversationId(undefined)

    getSchema(datasetId)
      .then(async (schemaRes) => {
        if (!isMounted) return
        const cols = schemaRes.columns || []
        setColumns(cols)
        const currentMeta = datasets.find((d) => d.dataset_id === datasetId)
        const sugResult = await getSuggestionsForDataset(
          datasetId,
          cols,
          undefined,
          currentMeta?.version || 1
        )
        if (isMounted) {
          setCategories(sugResult.categories || [])
        }
      })
      .catch(async (err) => {
        console.warn('Could not load schema for suggestions:', err)
        if (isMounted) {
          const sugResult = await getSuggestionsForDataset(datasetId, [])
          setCategories(sugResult.categories || [])
        }
      })
      .finally(() => {
        if (isMounted) setLoadingSuggestions(false)
      })

    return () => {
      isMounted = false
    }
  }, [datasetId, datasets])

  // Scroll to bottom when messages or loading state changes
  useEffect(() => {
    if (messages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, busy])

  // Auto-resize textarea
  const adjustTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`
    }
  }

  useEffect(() => {
    adjustTextareaHeight()
  }, [question])

  const handleProviderChange = (newProvider: string) => {
    setSelectedProvider(newProvider)
    const p = providers.find((pr) => pr.id === newProvider)
    if (p) {
      setSelectedModel(p.default_model)
    }
  }

  const ask = async (q?: string, forceFallback?: boolean) => {
    const query = (q ?? question).trim()
    if (!query || !datasetId || busy) return

    const effectiveFallback = forceFallback !== undefined ? forceFallback : useFallback
    const userMsgId = `user_${Date.now()}`
    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

    const newMessages: ChatMessage[] = [
      ...messages,
      {
        id: userMsgId,
        role: 'user',
        content: query,
        timestamp: nowStr,
      },
    ]

    setMessages(newMessages)
    setQuestion('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
    setBusy(true)
    setError(null)

    try {
      const res = await askAIAnalyst(
        datasetId,
        query,
        conversationId,
        effectiveFallback,
        selectedProvider,
        selectedModel || undefined
      )

      if (res.conversation_id) {
        setConversationId(res.conversation_id)
      }

      // Extract or compute contextual follow-up chips
      const followUps =
        res.follow_up_suggestions && res.follow_up_suggestions.length > 0
          ? res.follow_up_suggestions
          : generateFollowUpSuggestions(query, res.query_plan, res.result, columns)

      const assistantMsgId = `asst_${Date.now()}`
      setMessages([
        ...newMessages,
        {
          id: assistantMsgId,
          role: 'assistant',
          response: res,
          followUps,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e)
      setError(errMsg)
    } finally {
      setBusy(false)
    }
  }

  const handleAddToDashboard = async (msgId: string, resp: AIAnalyzeResponse) => {
    if (!datasetId) return
    try {
      const dash = await getDefaultDashboard()
      await addToDashboard(dash.id, {
        dataset_id: datasetId,
        question: resp.question,
        chart_type: resp.chart.type,
        result: resp.result.rows,
        insight: resp.insight,
        chart_spec: {
          dataset_id: datasetId,
          type: resp.chart.type as any,
          dimension: (resp.chart.x || resp.result.dimension) ?? null,
          metric: (resp.chart.y || resp.result.metric) ?? null,
          aggregation: resp.query_plan.metrics[0]?.aggregation || 'sum',
          filters: [],
          sort: resp.query_plan.sort[0]?.direction.toLowerCase() || 'desc',
          top_n: resp.query_plan.limit ?? null,
          title: resp.question,
        },
      })
      setAddedIds((prev) => ({ ...prev, [msgId]: true }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const handleCopyText = async (id: string, text: string) => {
    const success = await copyToClipboard(text)
    if (success) {
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
    }
  }

  const handleClearConversation = () => {
    setMessages([])
    setConversationId(undefined)
    setError(null)
    setQuestion('')
  }

  const currentDataset = datasets.find((d) => d.dataset_id === datasetId)
  const currentProviderInfo = providers.find((p) => p.id === selectedProvider)

  // Check if response represents a single KPI value
  const isKpiCard = (resp: AIAnalyzeResponse): boolean => {
    if (resp.chart?.type === 'kpi') return true
    if (resp.result?.row_count === 1 && resp.result?.rows?.length === 1) {
      const row = resp.result.rows[0]
      return Object.keys(row).length <= 2
    }
    return false
  }

  return (
    <div className="max-w-6xl mx-auto w-full min-h-[calc(100vh-6rem)] flex flex-col justify-between px-2 sm:px-4">
      {/* Top Navigation & Settings Bar */}
      <header className="sticky top-0 z-20 bg-slate-100/90 backdrop-blur-md pb-3 pt-1 border-b border-slate-200/80 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Title & Conversation Status */}
          <div className="flex items-center gap-3">
            
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900 tracking-tight">AI Analyst</h1>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 border border-brand-200/70">
                  Conversational Analytics
                </span>
                {conversationId && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 text-slate-600 hidden sm:inline-block">
                    {conversationId}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                DuckDB query engine with natural language synthesis.
              </p>
            </div>
          </div>

          {/* Right Toolbar: Provider, Model, Dataset & Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Model & Settings Toggle Pill */}
            <button
              onClick={() => setShowSettings(!showSettings)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-all ${
                showSettings
                  ? 'bg-brand-50 border-brand-300 text-brand-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Configure LLM provider and engine settings"
            >
              <span className="text-brand-600">⚡</span>
              <span className="capitalize">{selectedProvider}</span>
              {selectedModel && <span className="text-slate-400">· {selectedModel}</span>}
              <span className="text-[10px] text-slate-400 ml-0.5">▼</span>
            </button>

            {/* Dataset Selector Dropdown */}
            <div className="relative">
              <select
                aria-label="Select Dataset"
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm focus:outline-none focus:border-brand-500 cursor-pointer"
              >
                {datasets.length === 0 && <option value="">No datasets available</option>}
                {datasets.map((d) => (
                  <option key={d.dataset_id} value={d.dataset_id}>
                    📁 {d.dataset_name} ({(d.rows ?? 0).toLocaleString()} rows)
                  </option>
                ))}
              </select>
            </div>

            {/* New Chat Button */}
            {messages.length > 0 && (
              <button
                onClick={handleClearConversation}
                className="btn-secondary text-xs px-2.5 py-1.5 flex items-center gap-1.5 text-slate-600 hover:text-red-600"
                title="Start a fresh conversation"
              >
                <span>+</span>
                <span>New Chat</span>
              </button>
            )}
          </div>
        </div>

        {/* Expandable Model & Engine Settings Drawer */}
        {showSettings && (
          <div className="mt-3 p-3.5 bg-white border border-slate-200 rounded-xl shadow-md text-xs grid grid-cols-1 sm:grid-cols-3 gap-3 animate-fadeIn">
            {/* Provider selection */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">LLM Provider</label>
              <select
                className="input py-1 text-xs"
                value={selectedProvider}
                onChange={(e) => handleProviderChange(e.target.value)}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.configured ? '✓' : '(No API Key)'}
                  </option>
                ))}
              </select>
            </div>

            {/* Model selection */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Model</label>
              <select
                className="input py-1 text-xs"
                value={selectedModel}
                disabled={!currentProviderInfo || currentProviderInfo.models.length === 0}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {currentProviderInfo?.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {/* Offline engine toggle */}
            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2 rounded-lg border border-slate-200 hover:bg-slate-100 transition">
                <input
                  type="checkbox"
                  checked={useFallback}
                  onChange={(e) => setUseFallback(e.target.checked)}
                  className="rounded text-brand-600 focus:ring-brand-500"
                />
                <div>
                  <span className="font-semibold text-slate-700 block">Offline Local Engine</span>
                  <span className="text-[10px] text-slate-500 block">
                    Use deterministic parser with DuckDB without external LLM calls.
                  </span>
                </div>
              </label>
            </div>
          </div>
        )}
      </header>

      {/* Main Conversation Stream / Center Workspace */}
      <div className="flex-1 flex flex-col justify-center">
        {/* =========================================================================
            STATE 1: WELCOME SCREEN (When no messages exist)
           ========================================================================= */}
        {messages.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center max-w-3xl lg:max-w-4xl mx-auto w-full text-center py-8">
            {/* Welcoming Heading & Subtitle */}
            <div className="mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 text-2xl shadow-sm mb-3">
                ✦
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                What can we discover today?
              </h2>
              <p className="text-sm text-slate-500 mt-1.5 max-w-lg mx-auto">
                Ask questions in plain English to query metrics, analyze trends, compare segments, and uncover anomalies.
              </p>
            </div>

            {/* Prominent Question Composer */}
            <div className="w-full bg-white rounded-2xl border border-slate-300 shadow-md p-4 sm:p-5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 transition-all text-left">
              {/* Top Context Row */}
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 text-xs">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                    <span className="text-slate-400">📁</span>
                    <span className="font-semibold text-slate-900">
                      {currentDataset?.dataset_name || 'Select Dataset'}
                    </span>
                    {currentDataset && (
                      <span className="text-slate-400 text-[11px]">
                        ({(currentDataset.rows ?? 0).toLocaleString()} rows)
                      </span>
                    )}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {selectedProvider} · {selectedModel || 'default'}
                </span>
              </div>

              {/* Textarea Input */}
              <textarea
                ref={textareaRef}
                rows={2}
                value={question}
                disabled={!datasetId || busy}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    ask()
                  }
                }}
                placeholder={
                  datasetId
                    ? 'Ask anything about your data... (e.g. "What is total revenue?", "Show monthly orders")'
                    : 'Select a dataset to start querying...'
                }
                className="w-full resize-none bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />

              {/* Composer Controls Row */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 mt-1">
                <span className="text-[11px] text-slate-400 hidden sm:inline-block">
                  Shift + Enter for new line · Enter to submit
                </span>
                <button
                  onClick={() => ask()}
                  disabled={!question.trim() || !datasetId || busy}
                  className="btn-primary text-xs px-3.5 py-1.5 ml-auto flex items-center gap-1.5 rounded-xl disabled:opacity-40"
                >
                  <span>Ask Analyst</span>
                  <span className="text-xs">↑</span>
                </button>
              </div>
            </div>

            {/* Four Initial Suggestion Cards */}
            <div className="w-full mt-6">
              <div className="text-left mb-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Suggested Explorations
                </span>
                {loadingSuggestions && (
                  <span className="text-[11px] text-slate-400 animate-pulse">
                    Generating suggestions from schema…
                  </span>
                )}
              </div>

              {loadingSuggestions ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-20 bg-slate-200/60 rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : categories.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                  {categories.map((card) => {
                    let badgeColor = 'bg-blue-50 text-blue-700 border-blue-200'
                    let iconEmoji = '📊'
                    if (card.id === 'metrics') {
                      badgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      iconEmoji = '🔢'
                    } else if (card.id === 'trends') {
                      badgeColor = 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      iconEmoji = '📈'
                    } else if (card.id === 'comparisons') {
                      badgeColor = 'bg-amber-50 text-amber-700 border-amber-200'
                      iconEmoji = '🗺️'
                    } else if (card.id === 'quality') {
                      badgeColor = 'bg-purple-50 text-purple-700 border-purple-200'
                      iconEmoji = '🔍'
                    }

                    return (
                      <button
                        key={card.id}
                        disabled={!datasetId || busy}
                        onClick={() => ask(card.question)}
                        className="group p-3.5 bg-white border border-slate-200/90 hover:border-brand-400 rounded-xl shadow-sm hover:shadow-md transition-all text-left flex flex-col justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${badgeColor} flex items-center gap-1`}
                          >
                            <span>{iconEmoji}</span>
                            <span>{card.category}</span>
                          </span>
                          <span className="text-slate-300 group-hover:text-brand-500 transition-colors text-xs">
                            ↗
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-800 group-hover:text-brand-700 transition-colors leading-snug">
                          {card.question}
                        </p>
                        {card.description && (
                          <p className="text-[11px] text-slate-400 leading-tight">
                            {card.description}
                          </p>
                        )}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="card p-6 text-center text-xs text-slate-400">
                  {datasetId
                    ? 'No suggestions available for this dataset schema.'
                    : 'Connect or select a dataset above to view schema suggestions.'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =========================================================================
            STATE 2 & 3: CONVERSATION STREAM (When messages exist)
           ========================================================================= */}
        {messages.length > 0 && (
          <div className="space-y-6 pb-28 pt-2">
            {messages.map((msg) => {
              // User message bubble
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end gap-2.5">
                    <div className="max-w-xl bg-brand-600 text-white rounded-2xl rounded-tr-sm px-4 py-3 text-sm shadow-sm">
                      <p className="font-normal leading-relaxed">{msg.content}</p>
                      <span className="block text-[10px] text-brand-200 text-right mt-1.5">
                        {msg.timestamp}
                      </span>
                    </div>
                    <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center text-xs font-bold shrink-0 self-start">
                      You
                    </div>
                  </div>
                )
              }

              // Assistant Analytical Answer Card
              const resp = msg.response
              if (!resp) return null

              const isPlanOpen = showPlanFor === msg.id
              const isAdded = !!addedIds[msg.id]
              const currentViewMode = viewModes[msg.id] || 'split'
              const providerLabel = resp.provider || resp.parser_used
              const isKpi = isKpiCard(resp)
              const firstRow = resp.result?.rows?.[0]
              const singleValKey = firstRow
                ? Object.keys(firstRow).find(
                    (k) =>
                      typeof firstRow[k] === 'number' ||
                      k.toLowerCase().includes('total') ||
                      k.toLowerCase().includes('count')
                  ) || Object.keys(firstRow)[0]
                : null

              return (
                <div key={msg.id} className="flex gap-3">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-brand-600 to-indigo-500 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-sm self-start">
                    ✦
                  </div>

                  <div className="flex-1 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
                    {/* Assistant Response Header Bar */}
                    <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">AI Analyst</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-mono border border-brand-200 capitalize">
                          {providerLabel}
                        </span>
                        {resp.timing && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono flex items-center gap-1">
                            {resp.cache_hit || resp.timing.cache_hit ? (
                              <span className="text-emerald-600 font-bold">⚡ Cache Hit</span>
                            ) : (
                              <span>DuckDB: {resp.timing.duckdb_ms ?? 0}ms</span>
                            )}
                            <span>·</span>
                            <span>Total: {resp.timing.total_ms ?? 0}ms</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">{msg.timestamp}</span>
                    </div>

                    {/* Single KPI Metric Card (Rendered for single KPI results) */}
                    {isKpi && firstRow && singleValKey && (
                      <div className="bg-gradient-to-br from-brand-50/70 via-indigo-50/30 to-white rounded-xl border border-brand-100 p-4 flex items-center justify-between">
                        <div>
                          <span className="text-xs font-semibold text-brand-800 uppercase tracking-wider block">
                            {singleValKey.replace(/_/g, ' ')}
                          </span>
                          <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-0.5 block">
                            {fmt(firstRow[singleValKey])}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5 block">
                            Based on {currentDataset?.dataset_name || 'dataset'} calculations
                          </span>
                        </div>
                        <div className="text-3xl opacity-20">📊</div>
                      </div>
                    )}

                    {/* Narrative Text Explanation / Insight */}
                    {resp.insight && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5 flex items-start gap-3">
                        <span className="text-amber-600 text-base leading-none">💡</span>
                        <div className="flex-1 text-xs text-amber-950">
                          <span className="font-bold text-amber-900 block mb-0.5">
                            Analyst Insight:
                          </span>
                          <p className="leading-relaxed whitespace-pre-wrap">{resp.insight}</p>
                        </div>
                      </div>
                    )}

                    {/* Structured Visualizations & Table (When multiple rows exist) */}
                    {!isKpi && resp.result.rows && resp.result.rows.length > 0 && (
                      <div>
                        {/* View Mode Switcher */}
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-slate-800">
                            Analytics Results ({resp.result.row_count} rows)
                          </span>
                          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-xs bg-slate-50">
                            <button
                              onClick={() =>
                                setViewModes((prev) => ({ ...prev, [msg.id]: 'split' }))
                              }
                              className={`px-2 py-0.5 rounded font-medium transition ${
                                currentViewMode === 'split'
                                  ? 'bg-white shadow-xs text-brand-700 font-semibold'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Side by Side
                            </button>
                            <button
                              onClick={() =>
                                setViewModes((prev) => ({ ...prev, [msg.id]: 'chart' }))
                              }
                              className={`px-2 py-0.5 rounded font-medium transition ${
                                currentViewMode === 'chart'
                                  ? 'bg-white shadow-xs text-brand-700 font-semibold'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Chart
                            </button>
                            <button
                              onClick={() =>
                                setViewModes((prev) => ({ ...prev, [msg.id]: 'table' }))
                              }
                              className={`px-2 py-0.5 rounded font-medium transition ${
                                currentViewMode === 'table'
                                  ? 'bg-white shadow-xs text-brand-700 font-semibold'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Table
                            </button>
                          </div>
                        </div>

                        {/* Visualizations Container */}
                        <div
                          className={
                            currentViewMode === 'split'
                              ? 'grid grid-cols-1 lg:grid-cols-2 gap-4'
                              : 'space-y-4'
                          }
                        >
                          {/* Result Chart */}
                          {(currentViewMode === 'split' || currentViewMode === 'chart') && (
                            <div className="border border-slate-200 rounded-xl p-2 bg-white">
                              <ChartCard
                                title={`${(resp.chart.type || 'Bar').toUpperCase()} Chart`}
                                chartType={resp.chart.type || 'bar'}
                                data={resp.result.rows}
                                dimension={resp.chart.x || resp.result.dimension}
                                metric={resp.chart.y || resp.result.metric}
                                height={240}
                              />
                            </div>
                          )}

                          {/* Result Data Table */}
                          {(currentViewMode === 'split' || currentViewMode === 'table') && (
                            <div className="border border-slate-200 rounded-xl p-3 flex flex-col bg-white">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-semibold text-slate-700">
                                  Structured Data
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  Showing {Math.min(resp.result.rows.length, 50)} rows
                                </span>
                              </div>
                              <div className="overflow-auto max-h-64 border border-slate-100 rounded-lg">
                                <table className="min-w-full text-xs">
                                  <thead>
                                    <tr className="bg-slate-50 text-left text-slate-700 font-semibold border-b border-slate-200 sticky top-0">
                                      {resp.result.columns.map((col) => (
                                        <th
                                          key={col}
                                          className="px-2.5 py-1.5 font-semibold text-slate-700 whitespace-nowrap"
                                        >
                                          {col.replace(/_/g, ' ')}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {resp.result.rows.slice(0, 50).map((row, rIdx) => (
                                      <tr
                                        key={rIdx}
                                        className="border-t border-slate-100 hover:bg-slate-50 transition-colors"
                                      >
                                        {resp.result.columns.map((col, cIdx) => (
                                          <td
                                            key={cIdx}
                                            className="px-2.5 py-1.5 whitespace-nowrap font-mono text-slate-800"
                                          >
                                            {fmt(row[col])}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Query Plan & SQL Inspector */}
                    <div className="pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          onClick={() => setShowPlanFor(isPlanOpen ? null : msg.id)}
                          className="text-[11px] text-slate-500 hover:text-brand-600 font-medium flex items-center gap-1.5"
                        >
                          <span>{isPlanOpen ? '▼' : '▶'}</span>
                          <span>{isPlanOpen ? 'Hide SQL & Execution Plan' : 'Inspect SQL & Execution Plan'}</span>
                        </button>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() =>
                              handleCopyText(
                                msg.id,
                                resp.result.sql
                                  ? `${resp.insight}\n\nSQL:\n${resp.result.sql}`
                                  : resp.insight
                              )
                            }
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-medium transition"
                            title="Copy analysis and SQL to clipboard"
                          >
                            {copiedId === msg.id ? '✓ Copied' : '📋 Copy'}
                          </button>

                          <button
                            onClick={() =>
                              exportToCsv(
                                resp.question || 'query_result',
                                resp.result.rows,
                                resp.result.columns
                              )
                            }
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-medium transition"
                            title="Download results as CSV"
                          >
                            📥 Export CSV
                          </button>

                          <button
                            disabled={isAdded}
                            onClick={() => handleAddToDashboard(msg.id, resp)}
                            className="px-2 py-1 rounded bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 text-[11px] font-semibold transition disabled:opacity-50"
                            title="Pin this chart and insight to your dashboard"
                          >
                            {isAdded ? '✓ Pinned' : '📌 Pin to Dashboard'}
                          </button>
                        </div>
                      </div>

                      {/* Collapsible SQL code block */}
                      {isPlanOpen && (
                        <div className="mt-2.5 bg-slate-900 text-slate-100 rounded-xl p-3 text-xs font-mono space-y-2">
                          <div>
                            <span className="text-slate-400 block mb-1 text-[11px]">
                              DuckDB Executed SQL:
                            </span>
                            <code className="text-emerald-400 block bg-slate-950 p-2 rounded">
                              {resp.result.sql || 'SELECT * FROM dataset'}
                            </code>
                          </div>
                          <div>
                            <span className="text-slate-400 block mb-1 text-[11px]">
                              Validated Query Plan:
                            </span>
                            <pre className="text-slate-300 text-[11px] overflow-auto max-h-36 bg-slate-950 p-2 rounded">
                              {JSON.stringify(resp.query_plan, null, 2)}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Contextual Follow-Up Suggestions */}
                    {msg.followUps && msg.followUps.length > 0 && (
                      <div className="pt-2 border-t border-slate-100">
                        <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">
                          Suggested follow-ups:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {msg.followUps.map((followUp, fIdx) => (
                            <button
                              key={fIdx}
                              disabled={busy}
                              onClick={() => ask(followUp)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-slate-100 hover:bg-brand-50 text-slate-700 hover:text-brand-700 border border-slate-200/80 hover:border-brand-200 transition-all cursor-pointer shadow-xs disabled:opacity-50"
                            >
                              <span className="text-brand-500 text-[10px]">↳</span>
                              <span>{followUp}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}

            {/* Processing / Loading State */}
            {busy && (
              <div className="flex gap-3 animate-fadeIn">
                <div className="w-8 h-8 rounded-xl bg-brand-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                  ✦
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3 text-xs text-slate-600">
                  <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                  <span>
                    Querying {selectedProvider} ({selectedModel || 'default model'}), executing DuckDB query, and generating insights…
                  </span>
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>
        )}
      </div>

      {/* =========================================================================
          STATE 4: ERROR BANNER & RETRY
         ========================================================================= */}
      {error && (
        <div className="mb-3 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center justify-between gap-3 shadow-sm animate-fadeIn">
          <div>
            <span className="font-bold">Error executing query: </span>
            <span>{error}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setUseFallback(true)
                setError(null)
                if (messages.length > 0 && messages[messages.length - 1].role === 'user') {
                  ask(messages[messages.length - 1].content, true)
                }
              }}
              className="btn-danger text-[11px] px-2.5 py-1"
            >
              Retry with Local Engine
            </button>
            <button
              onClick={() => setError(null)}
              className="text-xs text-red-600 hover:text-red-900"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          BOTTOM QUESTION COMPOSER (Visible once in conversation mode)
         ========================================================================= */}
      {messages.length > 0 && (
        <div className="sticky bottom-0 bg-gradient-to-t from-slate-100 via-slate-100 to-transparent pt-4 pb-4 z-10 w-full">
          <div className="w-full bg-white rounded-2xl border border-slate-300 shadow-lg p-3 sm:p-4 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 transition-all">
            {/* Top context line */}
            <div className="flex items-center justify-between pb-2 mb-2 px-1 border-b border-slate-100 text-[11px]">
              <span className="text-slate-600 font-medium flex items-center gap-1.5">
                <span className="text-slate-400">📁</span>
                <span className="font-semibold text-slate-800">
                  {currentDataset?.dataset_name || datasetId}
                </span>
                {currentDataset && (
                  <span className="text-slate-400 font-mono">
                    ({(currentDataset.rows ?? 0).toLocaleString()} rows)
                  </span>
                )}
              </span>
              <span className="text-slate-400">
                {selectedProvider} · {selectedModel || 'default'}
              </span>
            </div>

            {/* Input row */}
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={question}
                disabled={!datasetId || busy}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    ask()
                  }
                }}
                placeholder="Ask a follow-up or a new question... (Enter to submit, Shift+Enter for new line)"
                className="flex-1 max-h-36 resize-none bg-transparent py-2 px-2 text-sm sm:text-base text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                onClick={() => ask()}
                disabled={!question.trim() || !datasetId || busy}
                className="btn-primary text-xs sm:text-sm px-4 py-2 rounded-xl shrink-0 disabled:opacity-40"
              >
                {busy ? 'Running…' : 'Send'}
                {!busy && <span className="ml-1">↑</span>}
              </button>
            </div>
          </div>
          <div className="text-center mt-1.5">
            <span className="text-[10px] text-slate-400">
              Prediqo AI Analyst · DuckDB Query Engine · Multi-LLM Synthesis
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
