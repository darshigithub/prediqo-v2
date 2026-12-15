import type {
  AIAnalyzeResponse,
  AIQueryPlan,
  ColumnMeta,
  DatasetProfile,
  SuggestionCategoryItem,
} from '../types'
import { getAISuggestions } from './api'

export interface DatasetSuggestionsResult {
  suggestions: string[]
  categories: SuggestionCategoryItem[]
  dataset_id: string
  version: number
}

// In-memory cache keyed by `${datasetId}:${version}`
const suggestionCache = new Map<string, DatasetSuggestionsResult>()

function cleanFriendlyName(name: string): string {
  return name.replace(/[_-]+/g, ' ').trim()
}

function titleCase(text: string): string {
  return cleanFriendlyName(text).replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * Validates whether a suggested question is grounded in the dataset columns.
 */
export function validateQuestionAgainstSchema(
  question: string,
  columns: ColumnMeta[]
): boolean {
  if (!question || !columns || columns.length === 0) return false
  const qLower = question.toLowerCase()

  // Standard safe universal questions
  if (
    qLower.includes('total row count') ||
    qLower.includes('missing or null values') ||
    qLower.includes('how many orders') ||
    qLower.includes('how many records')
  ) {
    return true
  }

  // Check if at least one column name or display name matches
  const hasColumnMatch = columns.some((c) => {
    const rawName = c.name.toLowerCase()
    const cleanName = cleanFriendlyName(c.name).toLowerCase()
    const dispName = (c.display_name || '').toLowerCase()
    return (
      (rawName.length > 2 && qLower.includes(rawName)) ||
      (cleanName.length > 2 && qLower.includes(cleanName)) ||
      (dispName.length > 2 && qLower.includes(dispName))
    )
  })

  return hasColumnMatch
}

/**
 * Deterministically generates up to 4 categorized suggestion cards strictly based on
 * dataset schema and profile metadata.
 *
 * If a category lacks necessary columns (e.g. no DATE column for trends), that category
 * will not generate a question depending on those missing columns.
 */
export function generateDeterministicSuggestions(
  _datasetId: string,
  columns: ColumnMeta[],
  _profile?: DatasetProfile,
  _version = 1
): { suggestions: string[]; categories: SuggestionCategoryItem[] } {
  if (!columns || columns.length === 0) {
    return { suggestions: [], categories: [] }
  }

  const idCols = columns.filter(
    (c) => c.semantic_type === 'ID' || (c.business_role || '').endsWith('identifier')
  )
  const idNames = new Set(idCols.map((c) => c.name.toLowerCase()))

  const dateCols = columns.filter(
    (c) => c.semantic_type === 'DATE' || c.name.toLowerCase().includes('date') || c.dtype.includes('datetime')
  )

  const measures = columns.filter(
    (c) => c.semantic_type === 'MEASURE' && !idNames.has(c.name.toLowerCase())
  )

  const revCol =
    measures.find(
      (c) =>
        c.business_role === 'revenue' ||
        ['revenue', 'sales', 'total_amount', 'amount', 'refund_amount', 'price'].some((k) =>
          c.name.toLowerCase().includes(k)
        )
    ) ||
    measures.find(
      (c) => !['rating', 'duration', 'score'].includes(c.business_role || '')
    ) ||
    measures[0]

  const ratingCol = columns.find(
    (c) => c.business_role === 'rating' || c.name.toLowerCase().includes('rating')
  )
  const deliveryCol = columns.find(
    (c) => c.business_role === 'duration' || ['delivery', 'shipping', 'transit'].some((k) => c.name.toLowerCase().includes(k))
  )
  const statusCol = columns.find(
    (c) => c.business_role === 'status' || c.name.toLowerCase().includes('status')
  )

  const categories = columns.filter(
    (c) =>
      (c.semantic_type === 'CATEGORY' || c.semantic_type === 'DIMENSION') &&
      !dateCols.includes(c) &&
      !idCols.includes(c)
  )

  const cityCol = columns.find(
    (c) =>
      c.business_role === 'geography' ||
      ['city', 'town', 'country', 'location', 'state', 'region'].some((k) =>
        c.name.toLowerCase().includes(k)
      )
  )
  const productCatCol = columns.find(
    (c) => c.business_role === 'category' || c.name.toLowerCase().includes('category')
  )
  const orderIdCol = idCols.find(
    (c) => c.business_role === 'order_identifier' || c.name.toLowerCase().includes('order')
  )
  const customerIdCol = idCols.find(
    (c) =>
      c.business_role === 'customer_identifier' ||
      ['customer', 'user', 'client'].some((k) => c.name.toLowerCase().includes(k))
  )

  const cards: SuggestionCategoryItem[] = []

  // 1. Metrics & Calculations
  let metricQ: string | null = null
  let metricDesc = 'Primary KPI and summary calculations'
  if (revCol) {
    const mName = revCol.display_name || titleCase(revCol.name)
    if (mName.toLowerCase().includes('revenue')) {
      metricQ = 'What is the total revenue?'
    } else {
      metricQ = `What is the total ${cleanFriendlyName(mName).toLowerCase()}?`
    }
    metricDesc = `Calculate overall sum and summary for ${cleanFriendlyName(mName).toLowerCase()}`
  } else if (measures.length > 0) {
    const mName = measures[0].display_name || titleCase(measures[0].name)
    metricQ = `What is the average ${cleanFriendlyName(mName).toLowerCase()}?`
    metricDesc = `Average and summary distribution for ${cleanFriendlyName(mName).toLowerCase()}`
  } else if (orderIdCol) {
    metricQ = 'How many orders are there?'
    metricDesc = 'Total transaction and order volume count'
  } else if (customerIdCol) {
    metricQ = 'How many customers are there?'
    metricDesc = 'Total distinct customer count'
  } else if (idCols.length > 0) {
    const rawName = idCols[0].name.toLowerCase().replace(/_id|id/g, '') || 'record'
    metricQ = `How many ${rawName}s are there?`
    metricDesc = `Total count of ${rawName}s`
  }

  if (metricQ) {
    cards.push({
      id: 'metrics',
      category: 'Metrics & calculations',
      question: metricQ,
      description: metricDesc,
      icon: 'calculator',
    })
  }

  // 2. Trends Over Time (ONLY if date columns exist)
  if (dateCols.length > 0) {
    let trendQ: string | null = null
    let trendDesc = 'Time-series progression and temporal patterns'
    if (revCol) {
      const mDisp = revCol.name.toLowerCase().includes('revenue')
        ? 'revenue'
        : cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
      trendQ = `How has ${mDisp} changed over time?`
      trendDesc = `Analyze monthly changes and trajectory in ${mDisp}`
    } else if (orderIdCol) {
      trendQ = 'How do orders change over time?'
      trendDesc = 'Historical order volume progression'
    } else if (measures.length > 0) {
      const mDisp = cleanFriendlyName(measures[0].display_name || measures[0].name).toLowerCase()
      trendQ = `How does ${mDisp} change over time?`
      trendDesc = `Temporal changes in ${mDisp}`
    } else {
      const dDisp = cleanFriendlyName(dateCols[0].display_name || dateCols[0].name).toLowerCase()
      trendQ = `How do records change over time by ${dDisp}?`
      trendDesc = `Time-series distribution across ${dDisp}`
    }

    if (trendQ) {
      cards.push({
        id: 'trends',
        category: 'Trends over time',
        question: trendQ,
        description: trendDesc,
        icon: 'trending-up',
      })
    }
  }

  // 3. Category or Geographic Comparisons (ONLY if category/dimension columns exist)
  if (productCatCol && revCol) {
    const catDisp = cleanFriendlyName(productCatCol.display_name || productCatCol.name).toLowerCase()
    const mDisp = revCol.name.toLowerCase().includes('revenue')
      ? 'revenue'
      : cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
    const catPlural = catDisp.endsWith('y') ? `${catDisp.slice(0, -1)}ies` : `${catDisp}s`
    cards.push({
      id: 'comparisons',
      category: 'Category comparisons',
      question: `Which ${catDisp} generates the most ${mDisp}?`,
      description: `Performance and breakdown across ${catPlural}`,
      icon: 'bar-chart-2',
    })
  } else if (cityCol && (revCol || orderIdCol)) {
    const cityDisp = cleanFriendlyName(cityCol.display_name || cityCol.name).toLowerCase()
    if (revCol) {
      const mDisp = revCol.name.toLowerCase().includes('revenue')
        ? 'revenue'
        : cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
      cards.push({
        id: 'comparisons',
        category: 'Geographic comparisons',
        question: `Which ${cityDisp} has the highest ${mDisp}?`,
        description: `Regional breakdown across ${cityDisp}s`,
        icon: 'map-pin',
      })
    } else {
      cards.push({
        id: 'comparisons',
        category: 'Geographic comparisons',
        question: `Which ${cityDisp} has the most orders?`,
        description: `Order concentration across ${cityDisp}s`,
        icon: 'map-pin',
      })
    }
  } else if (categories.length > 0 && revCol) {
    const cDisp = cleanFriendlyName(categories[0].display_name || categories[0].name).toLowerCase()
    const mDisp = revCol.name.toLowerCase().includes('revenue')
      ? 'revenue'
      : cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
    cards.push({
      id: 'comparisons',
      category: 'Category comparisons',
      question: `Show ${mDisp} by ${cDisp}.`,
      description: `Breakdown and comparison across ${cDisp}`,
      icon: 'bar-chart-2',
    })
  } else if (categories.length > 0) {
    const cDisp = cleanFriendlyName(categories[0].display_name || categories[0].name).toLowerCase()
    cards.push({
      id: 'comparisons',
      category: 'Category comparisons',
      question: `Which ${cDisp} has the most records?`,
      description: `Group distribution across ${cDisp}`,
      icon: 'bar-chart-2',
    })
  }

  // 4. Data Quality and Anomaly Exploration
  const colWithNull = columns.find((c) => (c.null_count ?? 0) > 0)
  if (colWithNull) {
    const cnDisp = cleanFriendlyName(colWithNull.display_name || colWithNull.name).toLowerCase()
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: `Are there missing values in ${cnDisp}?`,
      description: `Null and missing value distribution for ${cnDisp}`,
      icon: 'search',
    })
  } else if (revCol && (revCol.min !== null || revCol.max !== null)) {
    const mDisp = cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: `What are the minimum and maximum values of ${mDisp}?`,
      description: `Examine outliers and boundary distribution in ${mDisp}`,
      icon: 'search',
    })
  } else if (deliveryCol) {
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: 'What is the average delivery time and are there outliers?',
      description: 'Inspect delivery duration distribution and delays',
      icon: 'search',
    })
  } else if (ratingCol) {
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: 'What is the average customer rating?',
      description: 'Customer score distributions and satisfaction anomalies',
      icon: 'search',
    })
  } else if (statusCol && orderIdCol) {
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: 'How many orders are completed vs cancelled?',
      description: 'Identify cancellation or return drop-off rates',
      icon: 'search',
    })
  } else if (measures.length > 0) {
    const mDisp = cleanFriendlyName(measures[0].display_name || measures[0].name).toLowerCase()
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: `What are the minimum and maximum values of ${mDisp}?`,
      description: `Detect outliers, anomalies, and extreme values in ${mDisp}`,
      icon: 'search',
    })
  } else {
    cards.push({
      id: 'quality',
      category: 'Data quality & anomalies',
      question: 'Are there missing values in this dataset?',
      description: 'Dataset health and missing data completeness check',
      icon: 'search',
    })
  }

  // Generate flat suggestions list
  const flatSuggestions = cards.map((c) => c.question)
  if (revCol && dateCols.length > 0) {
    const mDisp = cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
    flatSuggestions.push(`Show monthly ${mDisp}.`)
  }
  if (categories.length > 0 && revCol) {
    const cDisp = cleanFriendlyName(categories[0].display_name || categories[0].name).toLowerCase()
    const mDisp = cleanFriendlyName(revCol.display_name || revCol.name).toLowerCase()
    flatSuggestions.push(`Show ${mDisp} by ${cDisp}.`)
  }

  return {
    suggestions: Array.from(new Set(flatSuggestions)).slice(0, 8),
    categories: cards.slice(0, 4),
  }
}

/**
 * Generates 2 to 3 contextual follow-up question chips based on:
 * - the user's analytical question
 * - the query plan (metrics, dimensions, filters)
 * - the executed results (rows, metric, dimension)
 * - available dataset columns
 */
export function generateFollowUpSuggestions(
  question: string,
  plan: AIQueryPlan | undefined,
  result: AIAnalyzeResponse['result'] | undefined,
  columns: ColumnMeta[]
): string[] {
  if (!columns || columns.length === 0) {
    return ['Only top 5', 'Show as bar chart', 'Show as line chart']
  }

  const dateCols = columns.filter(
    (c) => c.semantic_type === 'DATE' || c.name.toLowerCase().includes('date') || c.dtype.includes('datetime')
  )
  const categories = columns.filter(
    (c) =>
      (c.semantic_type === 'CATEGORY' || c.semantic_type === 'DIMENSION') &&
      !dateCols.includes(c)
  )
  const productCatCol = columns.find(
    (c) => c.business_role === 'category' || c.name.toLowerCase().includes('category')
  )
  const productCol = columns.find(
    (c) =>
      c.business_role === 'product_name' ||
      ['product', 'product_name', 'item'].includes(c.name.toLowerCase())
  )
  const cityCol = columns.find(
    (c) =>
      c.business_role === 'geography' ||
      ['city', 'town', 'country', 'location', 'state'].some((k) =>
        c.name.toLowerCase().includes(k)
      )
  )

  const dims = plan?.dimensions || []
  const qLower = question.toLowerCase()

  // Determine current metric
  let metricName = 'revenue'
  const metricCol = plan?.metrics?.[0]?.column || result?.metric
  if (metricCol) {
    const matched = columns.find((c) => c.name.toLowerCase() === metricCol.toLowerCase())
    metricName = matched
      ? cleanFriendlyName(matched.display_name || matched.name).toLowerCase()
      : cleanFriendlyName(metricCol).toLowerCase()
  } else if (qLower.includes('refund')) {
    metricName = 'refund amount'
  } else if (qLower.includes('order')) {
    metricName = 'orders'
  }

  const followUps: string[] = []

  // Case A: Single total calculation without dimensions (e.g. "What is the total refund amount?")
  if (dims.length === 0) {
    if (productCatCol) {
      const catDisp = cleanFriendlyName(productCatCol.display_name || productCatCol.name).toLowerCase()
      followUps.push(`Show ${metricName} by ${catDisp}.`)
    } else if (categories.length > 0) {
      const catDisp = cleanFriendlyName(categories[0].display_name || categories[0].name).toLowerCase()
      followUps.push(`Show ${metricName} by ${catDisp}.`)
    }

    if (dateCols.length > 0) {
      followUps.push(`How has ${metricName} changed monthly?`)
    }

    if (productCol) {
      const prodDisp = cleanFriendlyName(productCol.display_name || 'products').toLowerCase()
      followUps.push(`Which ${prodDisp} have the highest ${metricName}?`)
    } else if (cityCol) {
      const cityDisp = cleanFriendlyName(cityCol.display_name || cityCol.name).toLowerCase()
      followUps.push(`Which ${cityDisp} generates the most ${metricName}?`)
    }
  }

  // Case B: Grouped by a dimension (e.g. "Show refund amount by product category")
  else {
    const currDim = dims[0].toLowerCase()
    followUps.push('Only top 5')

    if (
      dateCols.length > 0 &&
      !dateCols.some((d) => d.name.toLowerCase() === currDim)
    ) {
      followUps.push(`How has ${metricName} changed monthly?`)
    }

    const otherCats = categories.filter((c) => c.name.toLowerCase() !== currDim)
    if (otherCats.length > 0) {
      const otherDisp = cleanFriendlyName(otherCats[0].display_name || otherCats[0].name).toLowerCase()
      followUps.push(`Show ${metricName} by ${otherDisp}.`)
    } else if (cityCol && cityCol.name.toLowerCase() !== currDim) {
      const cityDisp = cleanFriendlyName(cityCol.display_name || cityCol.name).toLowerCase()
      followUps.push(`Show ${metricName} by ${cityDisp}.`)
    } else {
      followUps.push('Show as a pie chart')
    }
  }

  // Case C: Time series queried
  if (
    qLower.includes('over time') ||
    qLower.includes('monthly') ||
    qLower.includes('trend') ||
    qLower.includes('daily')
  ) {
    followUps.length = 0
    if (productCatCol) {
      const catDisp = cleanFriendlyName(productCatCol.display_name || productCatCol.name).toLowerCase()
      followUps.push(`Compare ${metricName} by ${catDisp}.`)
    } else if (categories.length > 0) {
      const catDisp = cleanFriendlyName(categories[0].display_name || categories[0].name).toLowerCase()
      followUps.push(`Compare ${metricName} by ${catDisp}.`)
    }
    followUps.push('Show daily trend')
    followUps.push(`What is the total ${metricName}?`)
  }

  // Clean deduplication
  const seen = new Set<string>()
  const finalSuggestions: string[] = []
  for (const f of followUps) {
    const fn = f.trim()
    if (fn.toLowerCase() !== qLower && !seen.has(fn.toLowerCase())) {
      seen.add(fn.toLowerCase())
      finalSuggestions.push(fn)
    }
  }

  if (finalSuggestions.length < 2) {
    if (dateCols.length > 0 && !seen.has(`How has ${metricName} changed monthly?`.toLowerCase())) {
      finalSuggestions.push(`How has ${metricName} changed monthly?`)
    } else if (categories.length > 0 && !seen.has(`Show ${metricName} by ${(categories[0].display_name || categories[0].name).toLowerCase()}.`.toLowerCase())) {
      finalSuggestions.push(`Show ${metricName} by ${(categories[0].display_name || categories[0].name).toLowerCase()}.`)
    } else {
      finalSuggestions.push('Only top 5')
    }
  }

  return finalSuggestions.slice(0, 3)
}

/**
 * Fetches dynamic, dataset-aware question suggestions.
 * Uses cached suggestions if schema version hasn't changed.
 * Falls back gracefully to deterministic generation from schema metadata.
 */
export async function getSuggestionsForDataset(
  datasetId: string,
  columns?: ColumnMeta[],
  profile?: DatasetProfile,
  version = 1
): Promise<DatasetSuggestionsResult> {
  const cacheKey = `${datasetId}:${version}`

  if (suggestionCache.has(cacheKey)) {
    return suggestionCache.get(cacheKey)!
  }

  if (typeof window !== 'undefined') {
    try {
      const resp = await getAISuggestions(datasetId)

      // If backend provided structured categories
      if (resp.categories && resp.categories.length > 0) {
        const validCategories = resp.categories.filter((cat) =>
          columns && columns.length > 0
            ? validateQuestionAgainstSchema(cat.question, columns)
            : true
        )

        const result: DatasetSuggestionsResult = {
          suggestions: resp.suggestions || validCategories.map((c) => c.question),
          categories: validCategories.length > 0 ? validCategories : resp.categories,
          dataset_id: datasetId,
          version,
        }
        suggestionCache.set(cacheKey, result)
        return result
      }

      // Backend returned flat suggestions
      if (resp.suggestions && resp.suggestions.length > 0) {
        const deterministic = columns
          ? generateDeterministicSuggestions(datasetId, columns, profile, version)
          : { suggestions: resp.suggestions, categories: [] }

        const result: DatasetSuggestionsResult = {
          suggestions: resp.suggestions,
          categories: deterministic.categories,
          dataset_id: datasetId,
          version,
        }
        suggestionCache.set(cacheKey, result)
        return result
      }
    } catch (err) {
      console.warn(`Could not fetch remote suggestions for dataset ${datasetId}:`, err)
    }
  }

  // Local fallback from schema metadata
  if (columns && columns.length > 0) {
    const fallback = generateDeterministicSuggestions(datasetId, columns, profile, version)
    const result: DatasetSuggestionsResult = {
      suggestions: fallback.suggestions,
      categories: fallback.categories,
      dataset_id: datasetId,
      version,
    }
    suggestionCache.set(cacheKey, result)
    return result
  }

  return {
    suggestions: [],
    categories: [],
    dataset_id: datasetId,
    version,
  }
}

/**
 * Clear suggestion cache for a dataset when schema changes.
 */
export function invalidateSuggestionCache(datasetId?: string): void {
  if (datasetId) {
    for (const key of suggestionCache.keys()) {
      if (key.startsWith(`${datasetId}:`)) {
        suggestionCache.delete(key)
      }
    }
  } else {
    suggestionCache.clear()
  }
}
