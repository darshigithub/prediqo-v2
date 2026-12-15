import test from 'node:test'
import assert from 'node:assert/strict'
import {
  generateDeterministicSuggestions,
  generateFollowUpSuggestions,
  validateQuestionAgainstSchema,
  getSuggestionsForDataset,
  invalidateSuggestionCache,
} from '../src/services/suggestionService.ts'
import type { ColumnMeta } from '../src/types/index.ts'

const sampleColumns: ColumnMeta[] = [
  {
    name: 'order_id',
    dtype: 'int64',
    semantic_type: 'ID',
    business_role: 'order_identifier',
    display_name: 'Order ID',
    allowed_aggregations: ['COUNT', 'DISTINCT_COUNT'],
    unique_count: 50000,
    null_count: 0,
  },
  {
    name: 'ordered_at',
    dtype: 'datetime64[ns]',
    semantic_type: 'DATE',
    business_role: 'date',
    display_name: 'Ordered At',
    allowed_aggregations: ['MIN', 'MAX'],
    unique_count: 45000,
    null_count: 0,
  },
  {
    name: 'refund_amount',
    dtype: 'float64',
    semantic_type: 'MEASURE',
    business_role: 'revenue',
    display_name: 'Refund Amount',
    allowed_aggregations: ['SUM', 'AVG'],
    unique_count: 3200,
    null_count: 12,
    min: 0,
    max: 1200,
  },
  {
    name: 'product_category',
    dtype: 'string',
    semantic_type: 'CATEGORY',
    business_role: 'category',
    display_name: 'Product Category',
    allowed_aggregations: ['COUNT'],
    unique_count: 8,
    null_count: 0,
  },
  {
    name: 'country',
    dtype: 'string',
    semantic_type: 'DIMENSION',
    business_role: 'geography',
    display_name: 'Country',
    allowed_aggregations: ['COUNT'],
    unique_count: 14,
    null_count: 0,
  },
  {
    name: 'product_name',
    dtype: 'string',
    semantic_type: 'DIMENSION',
    business_role: 'product_name',
    display_name: 'Product Name',
    allowed_aggregations: ['COUNT'],
    unique_count: 500,
    null_count: 0,
  },
]

test('generateDeterministicSuggestions produces 4 categorized cards for complete schema', () => {
  const result = generateDeterministicSuggestions('ds_sample', sampleColumns)
  assert.equal(result.categories.length, 4)

  const ids = result.categories.map((c) => c.id)
  assert.deepEqual(ids, ['metrics', 'trends', 'comparisons', 'quality'])

  // Check categories
  const metricCard = result.categories.find((c) => c.id === 'metrics')
  assert.ok(metricCard?.question.toLowerCase().includes('refund amount'))

  const trendCard = result.categories.find((c) => c.id === 'trends')
  assert.ok(trendCard?.question.toLowerCase().includes('time'))

  const compCard = result.categories.find((c) => c.id === 'comparisons')
  assert.ok(compCard?.question.toLowerCase().includes('product category'))

  const qualCard = result.categories.find((c) => c.id === 'quality')
  assert.ok(qualCard?.question.toLowerCase().includes('missing values') || qualCard?.question.toLowerCase().includes('refund amount'))
})

test('generateDeterministicSuggestions omits trends and comparisons if columns are missing', () => {
  // Only numeric ID and value
  const sparseCols: ColumnMeta[] = [
    {
      name: 'row_id',
      dtype: 'int64',
      semantic_type: 'ID',
      business_role: 'identifier',
      display_name: 'Row ID',
      allowed_aggregations: ['COUNT'],
      unique_count: 100,
      null_count: 0,
    },
    {
      name: 'score',
      dtype: 'float64',
      semantic_type: 'MEASURE',
      business_role: 'measure',
      display_name: 'Score',
      allowed_aggregations: ['SUM', 'AVG'],
      unique_count: 80,
      null_count: 0,
    },
  ]

  const result = generateDeterministicSuggestions('ds_sparse', sparseCols)
  const ids = result.categories.map((c) => c.id)

  assert.ok(!ids.includes('trends'), 'Must not generate a trend question when no date column exists')
  assert.ok(!ids.includes('comparisons'), 'Must not generate category comparisons when no dimension columns exist')
  assert.ok(ids.includes('metrics'))
})

test('validateQuestionAgainstSchema correctly validates schema grounding', () => {
  assert.equal(validateQuestionAgainstSchema('What is the total refund amount?', sampleColumns), true)
  assert.equal(validateQuestionAgainstSchema('Show orders by country', sampleColumns), true)
  assert.equal(validateQuestionAgainstSchema('Which imaginary_alien_field is highest?', sampleColumns), false)
})

test('generateFollowUpSuggestions creates 2-3 contextual follow-up questions', () => {
  // Case A: Total calculation without dimensions
  const followUps = generateFollowUpSuggestions(
    'What is the total refund amount?',
    {
      intent: 'aggregation',
      table: 'orders',
      dimensions: [],
      metrics: [{ column: 'refund_amount', aggregation: 'SUM' }],
      filters: [],
      sort: [],
    },
    {
      columns: ['total'],
      rows: [{ total: 1000 }],
      row_count: 1,
      sql: 'SELECT SUM(refund_amount) FROM t',
      metric: 'refund_amount',
    },
    sampleColumns
  )

  assert.ok(followUps.length >= 2 && followUps.length <= 3)
  const text = followUps.join(' ').toLowerCase()
  assert.ok(text.includes('product category') || text.includes('monthly') || text.includes('products'))
})

test('caching and invalidation works as expected', async () => {
  invalidateSuggestionCache('ds_cache_test')
  const res1 = await getSuggestionsForDataset('ds_cache_test', sampleColumns, undefined, 1)
  assert.ok(res1.categories.length > 0)

  // Invalidate
  invalidateSuggestionCache('ds_cache_test')
  const res2 = await getSuggestionsForDataset('ds_cache_test', sampleColumns, undefined, 2)
  assert.equal(res2.version, 2)
})
