"""Suggestion engine: generates dataset-specific analytical questions based on semantic intelligence."""
from __future__ import annotations

import logging
import os
import re
from typing import Any

from ..models.dataset import ColumnMeta, StandardDataset
from .openai_client import openai_service
from .prompts import build_dataset_context

logger = logging.getLogger(__name__)


def generate_deterministic_suggestions(dataset: Any) -> list[str]:
    """Generates 6-10 useful analytical questions based strictly on semantic metadata and business roles.

    Enforces that IDs are counted rather than summed or averaged, avoiding invalid questions like
    'total order id' or 'monthly order id'.
    """
    if isinstance(dataset, dict):
        raw_cols = dataset.get("columns", [])
        columns = [
            ColumnMeta(
                name=c["name"],
                dtype=c.get("dtype", "string"),
                semantic_type=c.get("semantic_type", "DIMENSION"),
                unique_count=c.get("unique_count", 0),
                null_count=c.get("null_count", 0),
                business_role=c.get("business_role", "unknown"),
                display_name=c.get("display_name", c["name"]),
                allowed_aggregations=c.get("allowed_aggregations", []),
            )
            for c in raw_cols
        ]
    else:
        columns = dataset.columns


    def friendly_name(name: str) -> str:
        clean = re.sub(r"[_\-]+", " ", name).strip()
        return clean.title()

    # Partition columns semantically
    id_cols = [c for c in columns if c.semantic_type == "ID" or getattr(c, "business_role", "").endswith("identifier")]
    order_id_col = next((c for c in id_cols if getattr(c, "business_role", "") == "order_identifier" or "order" in c.name.lower()), None)
    customer_id_col = next((c for c in id_cols if getattr(c, "business_role", "") == "customer_identifier" or any(k in c.name.lower() for k in ("customer", "user"))), None)

    date_cols = [c for c in columns if c.semantic_type == "DATE" or "date" in c.name.lower()]

    # True measures (exclude IDs and non-additive metrics)
    id_names = {c.name.lower() for c in id_cols}
    measures = [
        c for c in columns
        if c.semantic_type == "MEASURE" and c.name.lower() not in id_names
    ]

    # Business role specific columns
    rev_col = next(
        (c for c in measures if getattr(c, "business_role", "") == "revenue" or any(k in c.name.lower() for k in ("revenue", "sales", "total_amount", "amount"))),
        None
    )
    if not rev_col and measures:
        # Fallback to first non-rating, non-duration measure
        rev_col = next(
            (c for c in measures if getattr(c, "business_role", "") not in ("rating", "duration", "score")),
            measures[0] if measures else None
        )

    rating_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "rating" or any(k in c.name.lower() for k in ("rating", "score"))),
        None
    )
    delivery_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "duration" or any(k in c.name.lower() for k in ("delivery", "shipping", "transit"))),
        None
    )

    categories = [
        c for c in columns
        if c.semantic_type in ("CATEGORY", "DIMENSION") and c not in date_cols and c not in id_cols
    ]

    city_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "geography" or any(k in c.name.lower() for k in ("city", "town", "location"))),
        None
    )
    product_cat_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "category" or "category" in c.name.lower()),
        None
    )
    product_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "product_name" or c.name.lower() in ("product", "product_name", "item")),
        None
    )
    status_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "status" or "status" in c.name.lower()),
        None
    )

    suggestions: list[str] = []

    # 1. Primary Revenue / Metric KPI
    if rev_col:
        m_name = getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)
        if "revenue" in m_name.lower():
            suggestions.append("What is the total revenue?")
        else:
            suggestions.append(f"What is the total {m_name.lower()}?")

    # 2. Category & Dimension Breakdown
    if product_cat_col and rev_col:
        cat_disp = getattr(product_cat_col, "display_name", "") or friendly_name(product_cat_col.name)
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else friendly_name(rev_col.name).lower()
        suggestions.append(f"Which {cat_disp.lower()} generates the most {m_disp}?")
        suggestions.append(f"Show {m_disp} by {cat_disp.lower()}.")
    elif categories and rev_col:
        c_disp = getattr(categories[0], "display_name", "") or friendly_name(categories[0].name)
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else friendly_name(rev_col.name).lower()
        suggestions.append(f"Show {m_disp} by {c_disp.lower()}.")

    # 3. Product Ranking
    if product_col and rev_col:
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else friendly_name(rev_col.name).lower()
        suggestions.append(f"What are the top 5 products by {m_disp}?")
    elif product_col and measures:
        suggestions.append(f"What are the top 5 products by {friendly_name(measures[0].name).lower()}?")

    # 4. Order Volume & Count Questions (Correct analytical phrasing for IDs)
    if order_id_col:
        suggestions.append("How many orders are there?")
        if city_col:
            city_disp = getattr(city_col, "display_name", "") or friendly_name(city_col.name)
            suggestions.append(f"Which {city_disp.lower()} has the most orders?")
        if date_cols:
            suggestions.append("How do orders change over time?")
    elif customer_id_col:
        suggestions.append("How many customers are there?")
    elif id_cols:
        raw_name = id_cols[0].name.lower().replace("_id", "").replace("id", "") or "record"
        suggestions.append(f"How many {raw_name}s are there?")

    # 5. Date / Time Series Questions (Revenue / Sales trend)
    if date_cols and rev_col:
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else friendly_name(rev_col.name).lower()
        suggestions.append(f"How does {m_disp} change over time?")
        suggestions.append(f"Show monthly {m_disp}.")

    # 6. Geography Ranking
    if city_col and rev_col:
        city_disp = getattr(city_col, "display_name", "") or friendly_name(city_col.name)
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else friendly_name(rev_col.name).lower()
        suggestions.append(f"Which {city_disp.lower()} has the highest {m_disp}?")

    # 7. Delivery Duration Questions
    if delivery_col:
        suggestions.append("What is the average delivery time?")
        if city_col:
            city_disp = getattr(city_col, "display_name", "") or friendly_name(city_col.name)
            suggestions.append(f"Which {city_disp.lower()} has the longest delivery time?")

    # 8. Customer Rating Questions
    if rating_col:
        suggestions.append("What is the average customer rating?")
        if city_col:
            city_disp = getattr(city_col, "display_name", "") or friendly_name(city_col.name)
            suggestions.append(f"Which {city_disp.lower()} has the highest average customer rating?")

    # 9. Status Filter Questions
    if status_col and order_id_col:
        suggestions.append("How many orders are completed?")

    # Deduplicate while preserving priority order
    seen = set()
    unique_suggestions: list[str] = []
    for s in suggestions:
        s_norm = s.strip()
        # Filter out any lingering nonsensical identifier aggregations
        s_lower = s_norm.lower()
        if "total order id" in s_lower or "average order id" in s_lower or "monthly order id" in s_lower:
            continue
        if s_lower not in seen:
            seen.add(s_lower)
            unique_suggestions.append(s_norm)

    # Return between 6 and 10 questions
    return unique_suggestions[:8]


def generate_categorized_suggestions(dataset: Any) -> list[dict[str, Any]]:
    """Generates up to 4 categorized suggestion cards strictly based on actual dataset schema.
    
    Categories:
    1. Metrics and calculations
    2. Trends over time (only if date columns exist)
    3. Category or geographic comparisons (only if categorical dimensions exist)
    4. Data quality and anomaly exploration
    
    If the dataset lacks required columns for a category, that category is not generated
    with invalid dependencies.
    """
    if isinstance(dataset, dict):
        raw_cols = dataset.get("columns", [])
        columns = [
            ColumnMeta(
                name=c["name"],
                dtype=c.get("dtype", "string"),
                semantic_type=c.get("semantic_type", "DIMENSION"),
                unique_count=c.get("unique_count", 0),
                null_count=c.get("null_count", 0),
                business_role=c.get("business_role", "unknown"),
                display_name=c.get("display_name", c["name"]),
                allowed_aggregations=c.get("allowed_aggregations", []),
                min=c.get("min"),
                max=c.get("max"),
                avg=c.get("avg"),
            )
            for c in raw_cols
        ]
    else:
        columns = dataset.columns

    def friendly_name(name: str) -> str:
        clean = re.sub(r"[_\-]+", " ", name).strip()
        return clean.title()

    id_cols = [c for c in columns if c.semantic_type == "ID" or getattr(c, "business_role", "").endswith("identifier")]
    order_id_col = next((c for c in id_cols if getattr(c, "business_role", "") == "order_identifier" or "order" in c.name.lower()), None)
    customer_id_col = next((c for c in id_cols if getattr(c, "business_role", "") == "customer_identifier" or any(k in c.name.lower() for k in ("customer", "user"))), None)

    date_cols = [c for c in columns if c.semantic_type == "DATE" or "date" in c.name.lower()]

    id_names = {c.name.lower() for c in id_cols}
    measures = [
        c for c in columns
        if c.semantic_type == "MEASURE" and c.name.lower() not in id_names
    ]

    rev_col = next(
        (c for c in measures if getattr(c, "business_role", "") == "revenue" or any(k in c.name.lower() for k in ("revenue", "sales", "total_amount", "amount", "refund_amount"))),
        None
    )
    if not rev_col and measures:
        rev_col = next(
            (c for c in measures if getattr(c, "business_role", "") not in ("rating", "duration", "score")),
            measures[0] if measures else None
        )

    rating_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "rating" or any(k in c.name.lower() for k in ("rating", "score"))),
        None
    )
    delivery_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "duration" or any(k in c.name.lower() for k in ("delivery", "shipping", "transit"))),
        None
    )

    categories = [
        c for c in columns
        if c.semantic_type in ("CATEGORY", "DIMENSION") and c not in date_cols and c not in id_cols
    ]

    city_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "geography" or any(k in c.name.lower() for k in ("city", "town", "country", "location", "state"))),
        None
    )
    product_cat_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "category" or "category" in c.name.lower()),
        None
    )
    product_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "product_name" or c.name.lower() in ("product", "product_name", "item")),
        None
    )
    status_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "status" or "status" in c.name.lower()),
        None
    )

    cards: list[dict[str, Any]] = []

    # 1. Metrics & Calculations
    metric_q = None
    metric_desc = "Primary KPI and summary calculations"
    if rev_col:
        m_name = getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)
        if "revenue" in m_name.lower():
            metric_q = "What is the total revenue?"
        elif "refund" in m_name.lower():
            metric_q = f"What is the total {m_name.lower()}?"
        else:
            metric_q = f"What is the total {m_name.lower()}?"
        metric_desc = f"Sum and total calculation for {m_name.lower()}"
    elif measures:
        m_name = getattr(measures[0], "display_name", "") or friendly_name(measures[0].name)
        metric_q = f"What is the average {m_name.lower()}?"
        metric_desc = f"Average and summary calculation for {m_name.lower()}"
    elif order_id_col:
        metric_q = "How many orders are there?"
        metric_desc = "Total transaction and order volume count"
    elif customer_id_col:
        metric_q = "How many customers are there?"
        metric_desc = "Total distinct customer count"
    elif id_cols:
        raw_name = id_cols[0].name.lower().replace("_id", "").replace("id", "") or "record"
        metric_q = f"How many {raw_name}s are there?"
        metric_desc = f"Total count of {raw_name}s"

    if metric_q:
        cards.append({
            "id": "metrics",
            "category": "Metrics and calculations",
            "question": metric_q,
            "description": metric_desc,
            "icon": "calculator",
        })

    # 2. Trends Over Time (ONLY if date column exists)
    if date_cols:
        d_col = date_cols[0]
        d_disp = getattr(d_col, "display_name", "") or friendly_name(d_col.name)
        trend_q = None
        trend_desc = "Time-series progression and temporal patterns"
        if rev_col:
            m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else (getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)).lower()
            trend_q = f"How has {m_disp} changed over time?"
            trend_desc = f"Analyze monthly changes and trajectory in {m_disp}"
        elif order_id_col:
            trend_q = "How do orders change over time?"
            trend_desc = "Historical order volume progression"
        elif measures:
            m_disp = (getattr(measures[0], "display_name", "") or friendly_name(measures[0].name)).lower()
            trend_q = f"How does {m_disp} change over time?"
            trend_desc = f"Temporal changes in {m_disp}"
        else:
            trend_q = f"How do records change over time by {d_disp.lower()}?"
            trend_desc = f"Time-series distribution across {d_disp.lower()}"

        if trend_q:
            cards.append({
                "id": "trends",
                "category": "Trends over time",
                "question": trend_q,
                "description": trend_desc,
                "icon": "trending-up",
            })

    # 3. Category or Geographic Comparisons (ONLY if category/dimension column exists)
    if product_cat_col and rev_col:
        cat_disp = getattr(product_cat_col, "display_name", "") or friendly_name(product_cat_col.name)
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else (getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)).lower()
        cat_plural = cat_disp.lower()[:-1] + "ies" if cat_disp.lower().endswith("y") else cat_disp.lower() + "s"
        cards.append({
            "id": "comparisons",
            "category": "Category or geographic comparisons",
            "question": f"Which {cat_disp.lower()} generates the most {m_disp}?",
            "description": f"Performance and distribution across {cat_plural}",
            "icon": "bar-chart-2",
        })
    elif city_col and (rev_col or order_id_col):
        city_disp = getattr(city_col, "display_name", "") or friendly_name(city_col.name)
        if rev_col:
            m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else (getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)).lower()
            cards.append({
                "id": "comparisons",
                "category": "Category or geographic comparisons",
                "question": f"Which {city_disp.lower()} has the highest {m_disp}?",
                "description": f"Regional breakdown across {city_disp.lower()}s",
                "icon": "map-pin",
            })
        else:
            cards.append({
                "id": "comparisons",
                "category": "Category or geographic comparisons",
                "question": f"Which {city_disp.lower()} has the most orders?",
                "description": f"Order concentration across {city_disp.lower()}s",
                "icon": "map-pin",
            })
    elif categories and rev_col:
        c_disp = getattr(categories[0], "display_name", "") or friendly_name(categories[0].name)
        m_disp = "revenue" if ("revenue" in rev_col.name.lower() or getattr(rev_col, "business_role", "") == "revenue") else (getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)).lower()
        cards.append({
            "id": "comparisons",
            "category": "Category or geographic comparisons",
            "question": f"Show {m_disp} by {c_disp.lower()}.",
            "description": f"Breakdown and comparison across {c_disp.lower()}",
            "icon": "bar-chart-2",
        })
    elif categories:
        c_disp = getattr(categories[0], "display_name", "") or friendly_name(categories[0].name)
        cards.append({
            "id": "comparisons",
            "category": "Category or geographic comparisons",
            "question": f"Which {c_disp.lower()} has the most records?",
            "description": f"Group distribution across {c_disp.lower()}",
            "icon": "bar-chart-2",
        })

    # 4. Data Quality and Anomaly Exploration
    col_with_null = next((c for c in columns if getattr(c, "null_count", 0) > 0), None)
    if col_with_null:
        cn_disp = getattr(col_with_null, "display_name", "") or friendly_name(col_with_null.name)
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": f"Are there missing values in {cn_disp.lower()}?",
            "description": f"Null and missing value distribution for {cn_disp.lower()}",
            "icon": "search",
        })
    elif rev_col and (getattr(rev_col, "min", None) is not None or getattr(rev_col, "max", None) is not None):
        m_disp = (getattr(rev_col, "display_name", "") or friendly_name(rev_col.name)).lower()
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": f"What are the minimum and maximum values of {m_disp}?",
            "description": f"Examine outliers and boundary distribution in {m_disp}",
            "icon": "search",
        })
    elif delivery_col:
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": "What is the average delivery time and are there outliers?",
            "description": "Inspect delivery duration distribution and delays",
            "icon": "search",
        })
    elif rating_col:
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": "What is the average customer rating?",
            "description": "Customer score distributions and satisfaction anomalies",
            "icon": "search",
        })
    elif status_col and order_id_col:
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": "How many orders are completed vs cancelled?",
            "description": "Identify unusual cancellation or drop-off rates",
            "icon": "search",
        })
    elif measures:
        m_disp = (getattr(measures[0], "display_name", "") or friendly_name(measures[0].name)).lower()
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": f"What are the minimum and maximum values of {m_disp}?",
            "description": f"Detect outliers, anomalies, and extreme values in {m_disp}",
            "icon": "search",
        })
    elif columns:
        cards.append({
            "id": "quality",
            "category": "Data quality and anomaly exploration",
            "question": "Are there missing values in this dataset?",
            "description": "Dataset health and missing data completeness check",
            "icon": "search",
        })

    return cards[:4]


def generate_follow_up_suggestions(
    dataset: Any,
    question: str,
    query_plan: Any,
    result: dict[str, Any],
) -> list[str]:
    """Generates 2 to 3 contextual follow-up question chips based on:
    - the actual question asked
    - the executed query plan (metrics, dimensions, filters)
    - the analytical result (row count, top rows)
    - available dataset columns and semantic metadata
    """
    if isinstance(dataset, dict):
        raw_cols = dataset.get("columns", [])
        columns = [
            ColumnMeta(
                name=c["name"],
                dtype=c.get("dtype", "string"),
                semantic_type=c.get("semantic_type", "DIMENSION"),
                unique_count=c.get("unique_count", 0),
                null_count=c.get("null_count", 0),
                business_role=c.get("business_role", "unknown"),
                display_name=c.get("display_name", c["name"]),
            )
            for c in raw_cols
        ]
    else:
        columns = dataset.columns

    def friendly_name(name: str) -> str:
        clean = re.sub(r"[_\-]+", " ", name).strip()
        return clean.title()

    date_cols = [c for c in columns if c.semantic_type == "DATE" or "date" in c.name.lower()]
    categories = [
        c for c in columns
        if c.semantic_type in ("CATEGORY", "DIMENSION") and c not in date_cols and c.semantic_type != "ID"
    ]
    product_cat_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "category" or "category" in c.name.lower()),
        None
    )
    product_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "product_name" or c.name.lower() in ("product", "product_name", "item")),
        None
    )
    city_col = next(
        (c for c in columns if getattr(c, "business_role", "") == "geography" or any(k in c.name.lower() for k in ("city", "town", "country", "location"))),
        None
    )

    # Determine current metric and dimension from plan or result
    plan_dict = query_plan.to_dict() if hasattr(query_plan, "to_dict") else (query_plan if isinstance(query_plan, dict) else {})
    dims = plan_dict.get("dimensions", [])
    metrics = plan_dict.get("metrics", [])
    metric_col = (metrics[0].get("column") if isinstance(metrics[0], dict) else getattr(metrics[0], "column", None)) if metrics else result.get("metric")
    metric_name = "revenue"
    if metric_col:
        matching_m = next((c for c in columns if c.name.lower() == metric_col.lower()), None)
        if matching_m:
            metric_name = (getattr(matching_m, "display_name", "") or friendly_name(matching_m.name)).lower()
        else:
            metric_name = friendly_name(metric_col).lower()
    elif "refund" in question.lower():
        metric_name = "refund amount"
    elif "revenue" in question.lower() or "sales" in question.lower():
        metric_name = "revenue"
    elif "order" in question.lower():
        metric_name = "orders"

    follow_ups: list[str] = []
    q_lower = question.lower()

    # Case A: User asked a total metric without dimensions (e.g. "What is the total refund amount?")
    if not dims:
        # 1. Dimension breakdown
        if product_cat_col:
            cat_disp = (getattr(product_cat_col, "display_name", "") or friendly_name(product_cat_col.name)).lower()
            follow_ups.append(f"Show {metric_name} by {cat_disp}.")
        elif categories:
            cat_disp = (getattr(categories[0], "display_name", "") or friendly_name(categories[0].name)).lower()
            follow_ups.append(f"Show {metric_name} by {cat_disp}.")

        # 2. Monthly / Time trend (if date exists)
        if date_cols:
            follow_ups.append(f"How has {metric_name} changed monthly?")

        # 3. Top entities / products ranking
        if product_col:
            prod_disp = (getattr(product_col, "display_name", "") or "products").lower()
            follow_ups.append(f"Which {prod_disp} have the highest {metric_name}?")
        elif city_col:
            city_disp = (getattr(city_col, "display_name", "") or friendly_name(city_col.name)).lower()
            follow_ups.append(f"Which {city_disp} generates the most {metric_name}?")

    # Case B: User asked a dimension breakdown (e.g. "Show refund amount by product category")
    elif dims:
        curr_dim = dims[0].lower()
        # 1. Limit filter
        follow_ups.append("Only top 5")

        # 2. Time progression if date columns exist
        if date_cols and not any(d.lower() in curr_dim for d in [c.name.lower() for c in date_cols]):
            follow_ups.append(f"How has {metric_name} changed monthly?")

        # 3. Cross-dimension comparison
        other_cats = [c for c in categories if c.name.lower() != curr_dim]
        if other_cats:
            other_disp = (getattr(other_cats[0], "display_name", "") or friendly_name(other_cats[0].name)).lower()
            follow_ups.append(f"Show {metric_name} by {other_disp}.")
        elif city_col and city_col.name.lower() != curr_dim:
            city_disp = (getattr(city_col, "display_name", "") or friendly_name(city_col.name)).lower()
            follow_ups.append(f"Show {metric_name} by {city_disp}.")
        else:
            follow_ups.append("Show as a pie chart")

    # Case C: Date / Time progression was asked
    if any(k in q_lower for k in ("over time", "monthly", "trend", "daily")):
        follow_ups = []
        if product_cat_col:
            cat_disp = (getattr(product_cat_col, "display_name", "") or friendly_name(product_cat_col.name)).lower()
            follow_ups.append(f"Compare {metric_name} by {cat_disp}.")
        elif categories:
            cat_disp = (getattr(categories[0], "display_name", "") or friendly_name(categories[0].name)).lower()
            follow_ups.append(f"Compare {metric_name} by {cat_disp}.")
        follow_ups.append("Show daily trend")
        follow_ups.append(f"What is the total {metric_name}?")

    # Safety deduplication and ensure 2-3 items
    unique_follow_ups: list[str] = []
    seen = set()
    for f in follow_ups:
        fnorm = f.strip()
        if fnorm.lower() != q_lower and fnorm.lower() not in seen:
            seen.add(fnorm.lower())
            unique_follow_ups.append(fnorm)

    if len(unique_follow_ups) < 2:
        if date_cols and f"How has {metric_name} changed monthly?".lower() not in seen:
            unique_follow_ups.append(f"How has {metric_name} changed monthly?")
        elif categories and f"Show {metric_name} by {(getattr(categories[0], 'display_name', '') or categories[0].name).lower()}.".lower() not in seen:
            unique_follow_ups.append(f"Show {metric_name} by {(getattr(categories[0], 'display_name', '') or categories[0].name).lower()}.")
        else:
            unique_follow_ups.append("Only top 5")

    return unique_follow_ups[:3]


# In-memory suggestions cache keyed by f"{dataset_id}:{version}"
_SUGGESTION_CACHE: dict[str, dict[str, Any]] = {}


def get_cached_suggestions(dataset_id: str, version: int = 1) -> Optional[dict[str, Any]]:
    return _SUGGESTION_CACHE.get(f"{dataset_id}:{version}")


def set_cached_suggestions(dataset_id: str, version: int, payload: dict[str, Any]) -> None:
    _SUGGESTION_CACHE[f"{dataset_id}:{version}"] = payload


def get_dataset_suggestions(dataset: Any, use_ai: bool = True) -> list[str]:
    """Hybrid suggestion engine: blends schema-based deterministic suggestions with optional AI suggestions."""
    # Check cache if dataset has dataset_id and version
    ds_id = getattr(dataset, "dataset_id", None) or (dataset.get("dataset_id") if isinstance(dataset, dict) else None)
    version = getattr(dataset, "version", 1) or (dataset.get("version", 1) if isinstance(dataset, dict) else 1)
    if ds_id:
        cached = get_cached_suggestions(ds_id, version)
        if cached and "suggestions" in cached:
            return cached["suggestions"]

    deterministic = generate_deterministic_suggestions(dataset)

    # For local/custom providers, use instant deterministic suggestions for speed
    active_provider = os.environ.get("LLM_PROVIDER", "").strip().lower()
    enable_ai_suggestions = os.environ.get("LLM_AI_SUGGESTIONS", "").strip().lower()

    if active_provider in ("custom", "ollama", "local", "vllm") and enable_ai_suggestions != "true":
        if ds_id:
            set_cached_suggestions(ds_id, version, {"suggestions": deterministic})
        return deterministic

    if not use_ai or not openai_service.is_configured():
        if ds_id:
            set_cached_suggestions(ds_id, version, {"suggestions": deterministic})
        return deterministic

    try:
        context = build_dataset_context(dataset)
        ai_suggestions = openai_service.generate_ai_suggestions(context)
        if not ai_suggestions:
            if ds_id:
                set_cached_suggestions(ds_id, version, {"suggestions": deterministic})
            return deterministic

        # Merge suggestions, prioritizing top deterministic, then AI
        merged = []
        seen = set()

        for s in deterministic[:5]:
            if s.lower() not in seen:
                seen.add(s.lower())
                merged.append(s)

        for s in ai_suggestions:
            s_clean = s.strip()
            # Safety filter against bad identifier aggregations from LLM
            if "total order id" in s_clean.lower() or "average order id" in s_clean.lower():
                continue
            if s_clean.lower() not in seen:
                seen.add(s_clean.lower())
                merged.append(s_clean)

        for s in deterministic[5:]:
            if s.lower() not in seen and len(merged) < 8:
                seen.add(s.lower())
                merged.append(s)

        res = merged[:8]
        if ds_id:
            set_cached_suggestions(ds_id, version, {"suggestions": res})
        return res
    except Exception as e:
        logger.info("AI suggestions skipped or timed out (%s), using instant schema suggestions.", e)
        if ds_id:
            set_cached_suggestions(ds_id, version, {"suggestions": deterministic})
        return deterministic

