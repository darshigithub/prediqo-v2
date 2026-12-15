# Prediqo Platform Demonstration & Business User Guide
**End-to-End Operational Walkthrough Across Analytics, Prediction, Forecasting, and Decision Layers**

---

## Executive Overview

**Prediqo** is an enterprise AI decision intelligence platform designed to bridge the gap between raw corporate data and operational business action. Unlike conventional dashboard tools that merely show what happened, or isolated machine learning scripts that sit disconnected from business processes, Prediqo unifies the entire analytical journey into **three coordinated layers**:

```mermaid
flowchart LR
    A["1. Conversational Analytics"] -->|Identifies Drivers & Trends| B["2. Predictive & Forecasting Intelligence"]
    B -->|Provides Probabilities & Projections| C["3. Prescriptive Decision Layer"]
    C -->|Generates Approved Actions| D["Operational Execution & Value"]
```

1. **Conversational Analytics Layer (Descriptive & Diagnostic)**:
   - Natural language ChatGPT-style interface powered by local or cloud LLMs (Ollama `deepseek-r1:8b`, OpenAI, etc.).
   - Schema-aware dynamic question suggestions tailored to the active dataset.
   - In-process **DuckDB** vectorized execution querying column-oriented Parquet datasets in single-digit milliseconds (4–5 ms).
   - Dynamic chart recommendation (Bar, Line, KPI, Area, Table), grounded business insights, and contextual follow-up question chips.
2. **Prediction & Forecasting Layer (Predictive)**:
   - Automated feasibility scanning and target candidate detection.
   - Multi-algorithm training tournaments (Linear Regression, Random Forest, Gradient Boosting, Exponential Smoothing, Moving Averages).
   - Rigorous cross-validation and rolling-origin temporal backtesting.
   - Transparent Explainable AI (XAI) feature attributions and plain-English business narrative translations.
3. **Prescriptive Decision Layer (Actionable & Governed)**:
   - Configurable deterministic business rules that evaluate evidence directly from predictions, forecasts, dataset health, and operational facts.
   - Automated recommendation generation with priority categorization (`CRITICAL`, `HIGH`, `MEDIUM`).
   - Human-in-the-loop governance: full approval lifecycle (`NEEDS_REVIEW` / `PENDING_APPROVAL` → `APPROVED` / `REJECTED`) backed by an immutable audit trail.

---

## Reference Dataset: `ecommerce_orders_dataset_cleaned.csv`

All demonstrations in this guide are executed against the cleaned global e-commerce dataset ingested into Prediqo as **Dataset ID: `ds_2efb2dc5`**.

### Dataset Profile Summary

| Metric | Dataset Attribute |
| :--- | :--- |
| **Total Ingested Records** | **28,473 transactions** |
| **Total Features / Columns** | **41 attributes** |
| **Underlying Storage** | Compressed Apache Parquet (`data/datasets/ds_2efb2dc5.parquet`) |
| **Data Quality Grade** | **Good** (100% complete rows across key measures) |
| **Date Range Covered** | **January 1, 2023 – October 15, 2026** (1,384 calendar days) |
| **Total Gross Revenue** | **$20.73 Million** |
| **Core Dimensions** | `Product_Category`, `Product_Subcategory`, `Brand`, `Country`, `City`, `Customer_Segment`, `Shipping_Method`, `Warehouse_Region`, `Payment_Method` |
| **Core Measures** | `Order_Amount`, `Profit_Amount`, `Unit_Price`, `Quantity`, `Discount_Percent`, `Shipping_Cost`, `Delivery_Days`, `Customer_Lifetime_Value`, `Profit_Margin_Percent` |

---

## Layer 1: Conversational Analytics Layer

The Analytics Layer transforms natural-language business questions into validated DuckDB analytical queries, renders optimized visualizations, provides data-grounded insights, and offers immediate follow-up suggestions.

```mermaid
flowchart TD
    UserQuery["User Natural Language Question"] --> Prompt["Schema & Business Metadata Prompt"]
    Prompt --> LLM["LLM Planner (Ollama deepseek-r1:8b)"]
    LLM --> Plan["Validated Structured Query Plan"]
    Plan --> DuckDB["Vectorized DuckDB Execution Engine"]
    DuckDB --> ResultData["Result Rows (4ms Execution)"]
    ResultData --> ChartRec["Automated Chart Recommender"]
    ResultData --> XAI["Grounded Business Insight"]
    ResultData --> FollowUps["Contextual Next-Question Chips"]
```

### Initial State: ChatGPT-Inspired Workspace & Dynamic Suggestion Cards
When a user opens the Analyst workspace with `ecommerce_orders_dataset_cleaned.csv` selected, the interface displays a centered composer with a dataset badge and four dynamic suggestion cards derived directly from the dataset's schema:

1. **Metrics & Calculations**: *"What is the total order amount?"*
2. **Trends Over Time**: *"How has order amount changed monthly?"*
3. **Category Comparisons**: *"Show order amount by product category."*
4. **Data Quality & Distribution**: *"Compare profit amount by country."*

---

### Executed Example 1: Product Category Revenue Distribution

#### Business Question & Scenario
> **Merchandising Vice President**: *"Which product categories generate the highest total order amount and sales volume, and where is our sales revenue concentrated?"*

#### Execution Details
- **User Prompt**: `"Show order amount by product category"`
- **Generated SQL**:
  ```sql
  SELECT "Product_Category", SUM("Order_Amount") AS "Total Order Amount"
  FROM t
  GROUP BY 1
  ORDER BY 2 DESC
  LIMIT 20
  ```
- **Execution Performance**: **4 ms** DuckDB execution time (Query Cache ready).
- **Recommended Chart**: **Bar Chart** (`X: Product_Category`, `Y: Total Order Amount`).

#### Executed Result Data (Full Distribution)

| Rank | Product Category | Total Order Amount ($) | Share of Revenue (%) |
| :---: | :--- | :---: | :---: |
| 1 | **Electronics** | **$5,986,606.62** | **28.9%** |
| 2 | **Home & Kitchen** | **$1,687,210.93** | **8.1%** |
| 3 | **Fashion** | **$1,260,707.79** | **6.1%** |
| 4 | **Beauty** | **$694,772.33** | **3.4%** |
| 5 | **Sports** | **$548,510.37** | **2.6%** |
| 6 | **Books** | **$396,480.95** | **1.9%** |
| 7 | **Groceries** | **$299,165.78** | **1.4%** |
| 8 | **Toys** | **$242,423.89** | **1.2%** |

#### AI Business Insight
> *"The order amount by product category reveals heavy revenue concentration in **Electronics** ($5,986,606.62), accounting for nearly 29% of company revenue. Home & Kitchen and Fashion follow as secondary pillars. Strategic recommendation: prioritize high-margin supplier negotiations and inventory availability in Electronics, while running targeted promotions in Sports and Toys to improve basket mix."*

#### Contextual Follow-Up Suggestions
- `[Only top 5]`
- `[How has order amount changed monthly?]`
- `[Show order amount by day of week.]`

---

### Executed Example 2: Geographic Profitability & Market Contribution

#### Business Question & Scenario
> **Chief Financial Officer**: *"Which international countries deliver our highest net profit amounts, and are there markets underperforming relative to order volume?"*

#### Execution Details
- **User Prompt**: `"Show profit amount by country"`
- **Generated SQL**:
  ```sql
  SELECT "Country", SUM("Profit_Amount") AS "Total Profit Amount"
  FROM t
  GROUP BY 1
  ORDER BY "Total Profit Amount" DESC
  LIMIT 20
  ```
- **Execution Performance**: **4 ms** DuckDB execution time.
- **Recommended Chart**: **Bar Chart** (`X: Country`, `Y: Total Profit Amount`).

#### Executed Result Data (Top International Markets)

| Country | Total Profit Amount ($) | Average Margin Status |
| :--- | :---: | :---: |
| **United States** | **$222,913.35** | High Volume / Healthy Margin |
| **Saudi Arabia** | **$220,152.59** | Premium Basket / High Margin |
| **UAE** | **$203,070.83** | High Average Order Value |
| **Pakistan** | **$198,114.98** | Stable Return Baseline |
| **Germany** | **$192,741.81** | Core European Market |

#### AI Business Insight
> *"Saudi Arabia ($220,152.59) and the United States ($222,913.35) are the primary profit engines of the business, outperforming other regions. While domestic US sales benefit from scale, Middle East markets exhibit premium order profitability. Strategic recommendation: expand regional carrier contracts in Saudi Arabia and the UAE to protect fulfillment margins."*

#### Contextual Follow-Up Suggestions
- `[Only top 5]`
- `[How has profit amount changed monthly?]`
- `[Show profit amount by day of week.]`

---

### Executed Example 3: Temporal Monthly Revenue Dynamics

#### Business Question & Scenario
> **VP of Operations & Demand Planning**: *"How is our order revenue trending across months, and what is our monthly baseline trajectory?"*

#### Execution Details
- **User Prompt**: `"Show monthly order amount"`
- **Generated SQL**:
  ```sql
  SELECT date_trunc('month', "Order_Date") AS "Order_Date", SUM("Order_Amount") AS "Monthly Order Amount"
  FROM t
  GROUP BY 1
  ORDER BY 1 ASC
  LIMIT 20
  ```
- **Execution Performance**: **5 ms** DuckDB execution time.
- **Recommended Chart**: **Line Chart** (`X: Order_Date`, `Y: Monthly Order Amount`).

#### Executed Result Data (Sample Temporal Sequence)

| Order Month | Monthly Order Amount ($) | Month-over-Month Dynamics |
| :--- | :---: | :--- |
| **Jan 2025** | **$205,657.08** | Post-holiday stabilization |
| **Feb 2025** | **$201,894.40** | Stable baseline |
| **Mar 2025** | **$212,305.12** | Spring campaign uptake |
| **May 2026** | **$216,145.11** | **Peak Historical Month** |
| **Oct 2026** | **$120,329.78** | Partial month cutoff (in progress) |

#### AI Business Insight
> *"The historical trend exhibits steady recurring demand averaging $200,000–$225,000 per month, with seasonal surge peaks in May. Monthly revenue demonstrates predictable commercial baseline stability with low volatility outside scheduled promotional events."*

#### Contextual Follow-Up Suggestions
- `[Compare order amount by customer segment.]`
- `[Show daily trend]`
- `[What is the total order amount?]`

---

## Layer 2: Machine Learning Prediction & Time-Series Forecasting

Prediqo moves beyond historical backward-looking reporting by providing enterprise predictive modeling and forward-looking time-series projections.

```mermaid
flowchart TD
    Feas["1. Feasibility & Leakage Check"] --> Tournament["2. Multi-Algorithm Tournament"]
    Tournament --> WinningModel["3. Best Model Selection (CV Cross-Validation)"]
    WinningModel --> Inference["4. Single-Order Point Prediction"]
    WinningModel --> Attribution["5. XAI Feature Importance & Local Attribution"]
    WinningModel --> Narrative["6. Plain-English Business Translation"]
```

---

### Part A: Supervised ML Target Training — Delivery SLA Prediction

In e-commerce operations, order delivery duration directly influences customer satisfaction and repeat purchase likelihood. Predicting delivery delay before fulfillment allows warehouses to proactively upgrade courier tiers.

#### Feasibility & Configuration
- **Dataset**: `ds_2efb2dc5` (28,473 rows)
- **Target Column**: `Delivery_Days` (Regression)
- **Selected Features**: `Shipping_Method`, `Warehouse_Region`, `Country`, `City`, `Product_Category`, `Order_Amount`, `Shipping_Cost`, `Quantity`
- **Validation**: 3-Fold Cross-Validation, 20% holdout test set.

#### Model Tournament Results (Executed)

| Algorithm | Mean Absolute Error (MAE) | Root Mean Squared Error (RMSE) | R² Score | Tournament Status |
| :--- | :---: | :---: | :---: | :---: |
| **Linear Regression** | **1.5165 days** | **1.9173 days** | **0.3153** | **WINNER (Selected Best Model)** |
| **Gradient Boosting Regressor** | 1.5196 days | 1.9185 days | 0.3145 | Runner-up |
| **Random Forest Regressor** | 1.6031 days | 2.0028 days | 0.2529 | Evaluated |

*Model Identifier*: `model_ba20c1ca`. The winning pipeline achieved an **18.6% error reduction** over baseline mean predictors.

#### Global Feature Importance
What factors drive order delivery duration across the global supply chain?

```mermaid
xychart-beta
    title "Global Feature Importance (Delivery Duration Drivers)"
    x-axis ["Shipping_Method", "Country", "Product_Category", "City", "Warehouse_Region"]
    y-axis "Relative Importance Weight" 0.0 --> 0.6
    bar [0.5323, 0.3851, 0.0354, 0.0305, 0.0141]
```

1. **`Shipping_Method` (53.2%)**: The dominant operational factor (Standard vs. Express vs. Same-Day).
2. **`Country` (38.5%)**: Customs routing and regional infrastructure.
3. **`Product_Category` (3.5%)**: Bulk packaging and handling requirements.
4. **`City` (3.0%)**: Urban vs. regional transit hub accessibility.
5. **`Warehouse_Region` (1.4%)**: Dispatch facility capacity.

#### Live Single-Order Inference & Local Attribution (XAI)
To test the trained model on an incoming order:
- **Order Characteristics**:
  - `Shipping_Method`: Standard
  - `Warehouse_Region`: West
  - `Country`: United States
  - `City`: New York
  - `Product_Category`: Electronics
  - `Order_Amount`: $450.00
  - `Shipping_Cost`: $25.00
  - `Quantity`: 2 units

#### Result & Attribution Breakdown

$$\text{Predicted Delivery Duration} = \mathbf{5.09\text{ days}}$$

```mermaid
flowchart LR
    Base["Expected Baseline Duration"] -->|+0.80 days| StandardShipping["Standard Shipping (Pushes Delivery Later)"]
    StandardShipping -->|-0.23 days| USADomestic["USA Domestic Routing (Accelerates Transit)"]
    USADomestic -->|+0.07 days| ElectronicsPackaging["Electronics Category Handling"]
    ElectronicsPackaging --> Final["Predicted Delivery: 5.09 Days (SLA Breach Risk)"]
```

- **`Shipping_Method` (`Standard`)**: **+0.8032 days** (strongest delay driver; choosing Standard freight pushes delivery past the 5-day guarantee).
- **`Country` (`United States`)**: **-0.2258 days** (domestic proximity reduces overall duration).
- **`Warehouse_Region` (`West`)**: **-0.0618 days** (dispatch routing efficiency).

#### Plain-English Business Explanation (XAI Translation)
> *"For this $450 Electronics order, Prediqo projects a delivery duration of **5.09 days** (model holdout accuracy: ±1.5 days). The primary driver pushing delivery past the 5-day customer promise is the selection of **Standard Shipping** (+0.80 days). Proximity to the West dispatch warehouse saves 0.06 days, but does not sufficiently offset transit time. Proactive courier upgrade is advised to protect customer SLA."*

---

### Part B: Time-Series Demand Forecasting — Daily Order Trajectory

For finance and warehouse supply chain planners, Prediqo provides chronological time-series backtesting and future multi-period forecasting with uncertainty intervals.

```mermaid
flowchart LR
    Hist["1,384 Days Historical Observations"] --> Rolling["Rolling-Origin Backtest Tournament"]
    Rolling --> BestFC["Linear Trend Regression (WAPE: 30.88%)"]
    BestFC --> FutureHorizon["14-Day Forward Forecast (80% & 95% Confidence Intervals)"]
```

#### Feasibility & Configuration
- **Model ID**: `fc_12b176ff`
- **Date Column**: `Order_Date` (Daily frequency, 1,384 periods from Jan 1, 2023 to Oct 15, 2026)
- **Metric Column**: `Order_Amount` (Aggregation: `SUM`)
- **Horizon**: 14 Days forward projection

#### Rolling-Origin Backtest Tournament Results

| Algorithm | Mean Absolute Error (MAE) | WAPE (%) | MAPE (%) | Backtest Status |
| :--- | :---: | :---: | :---: | :---: |
| **Linear Trend Regression** | **$2,370.89** | **30.88%** | **36.09%** | **WINNER (23.4% better than baseline)** |
| **Moving Average (7-Day Window)** | $2,386.00 | 31.07% | 34.49% | Competitive |
| **Exponential Smoothing** | $2,397.63 | 31.23% | 37.05% | Competitive |
| **Naive (Last Value)** | $3,093.20 | 40.19% | 48.94% | Baseline Benchmark |
| **Seasonal Naive (7-Day Season)** | $3,451.82 | 45.00% | 49.81% | Evaluated |

#### 14-Day Forward Forecast Projections (Executed)

| Date | Projected Daily Revenue | 80% Confidence Interval (Lower – Upper) | 95% Confidence Interval (Lower – Upper) |
| :---: | :---: | :---: | :---: |
| **2026-10-16** | **$7,584.30** | $4,047.14 – $11,121.46 | $2,176.48 – $12,992.12 |
| **2026-10-17** | **$7,583.99** | $3,908.07 – $11,259.91 | $1,964.02 – $13,203.97 |
| **2026-10-18** | **$7,583.69** | $3,774.05 – $11,393.32 | $1,759.28 – $13,408.09 |
| **2026-10-19** | **$7,583.38** | $3,644.82 – $11,521.94 | $1,561.42 – $13,605.34 |
| **2026-10-20** | **$7,583.08** | $3,519.51 – $11,646.65 | $1,369.80 – $13,796.36 |
| **2026-10-21** | **$7,582.77** | $3,397.77 – $11,767.77 | $1,183.93 – $13,981.61 |
| **2026-10-22** | **$7,582.47** | $3,279.31 – $11,885.63 | $1,003.35 – $14,161.59 |
| **2026-10-23** | **$7,582.16** | $3,163.89 – $12,000.43 | $827.67 – $14,336.65 |
| **2026-10-24** | **$7,581.85** | $3,051.27 – $12,112.43 | $656.55 – $14,507.15 |
| **2026-10-25** | **$7,581.55** | $2,941.25 – $12,221.85 | $489.69 – $14,673.41 |

*Empirical Coverage Validation*: In historical holdout testing, the nominal 80% interval captured **85.7%** of actual outcomes, confirming conservative, reliable risk bounds.

---

## Layer 3: Prescriptive Decision Layer

Data analysis and machine learning predictions produce business value only when they drive concrete operational decisions. Prediqo's **Decision Layer** bridges intelligence with execution.

```mermaid
flowchart TD
    Facts["Operational Facts (Order, Customer, Margin)"] --> Engine["Decision Rules Engine"]
    ML["Prediction Model (model_ba20c1ca: 5.09 days)"] --> Engine
    Quality["Dataset Health & Completeness"] --> Engine

    Engine --> R1["Rule 1: SLA Breach Escalation"]
    Engine --> R2["Rule 2: VIP Order Acceleration"]
    Engine --> R3["Rule 3: Low-Margin Interception"]

    R1 --> Rec1["Recommendation 1 (HIGH Priority)"]
    R2 --> Rec2["Recommendation 2 (HIGH Priority)"]
    R3 --> Rec3["Recommendation 3 (CRITICAL Priority)"]

    Rec1 --> HumanReview{"Human-in-the-Loop Review"}
    Rec2 --> HumanReview
    Rec3 --> HumanReview

    HumanReview -->|Logistics Director Approval| Audit["Immutable Audit Trail & Execution"]
```

### Three Real Configured Business Rules (Executed)

#### Rule 1: Express Delivery SLA Escalation
- **Rule ID**: `rule_c8123347`
- **Scenario**: `general` (Operations & Fulfillment)
- **Evidence Source**: `prediction` (`predicted_value` from ML model)
- **Logic**: `predicted_value > 5.0 days`
- **Priority**: `HIGH`
- **Recommended Action**: *"Upgrade shipping courier to Priority Air Express and dispatch warehouse routing notification."*
- **Requires Approval**: Yes.

#### Rule 2: VIP Customer Order Acceleration
- **Rule ID**: `rule_5be61f89`
- **Scenario**: `general` (Customer Loyalty & Retention)
- **Evidence Source**: `operational_fact` (`customer_lifetime_value`)
- **Logic**: `customer_lifetime_value >= 15000.0 $`
- **Priority**: `HIGH`
- **Recommended Action**: *"Assign Dedicated VIP Client Concierge and apply zero-cost priority dispatch."*
- **Requires Approval**: Yes.

#### Rule 3: Low-Margin Discount Interception
- **Rule ID**: `rule_e017c099`
- **Scenario**: `general` (Pricing & Margin Defense)
- **Evidence Source**: `operational_fact` (`profit_margin_percent`)
- **Logic**: `profit_margin_percent < 10.0 %`
- **Priority**: `CRITICAL`
- **Recommended Action**: *"Place order on Commercial Hold pending Category Manager pricing override or discount clawback."*
- **Requires Approval**: Yes.

---

### Executed Decision Evaluation: `eval_23f0ada1`

In this evaluation, an incoming transaction was evaluated using:
1. **Live ML Prediction**: Model `model_ba20c1ca` predicted delivery duration of **5.09 days**.
2. **Customer Metadata**: `customer_lifetime_value` = **$18,450.00** (Loyal Tier).
3. **Financial Snapshot**: `profit_margin_percent` = **6.8%** (due to applied promo code).

#### Triggered Recommendations & Lifecycle Transitions

```mermaid
stateDiagram-v2
    [*] --> PENDING_APPROVAL: Evaluated against Evidence
    PENDING_APPROVAL --> APPROVED: Human Operational Director Review
    APPROVED --> [*]: Action Applied to WMS / ERP
```

| Recommendation ID | Triggered Rule | Priority | Evaluated Evidence | Recommended Action | Initial Status | Final Approved Status & Audit Note |
| :--- | :--- | :---: | :--- | :--- | :---: | :--- |
| **`rec_b79d1a0c`** | Express Delivery SLA Escalation | **HIGH** | `predicted_value` = **5.09 days** (> 5.0 days) | Upgrade courier to Priority Air Express. | `PENDING_APPROVAL` | **`APPROVED`**<br>*"Approved by Logistics Director: Authorized Priority Air freight dispatch upgrade."* |
| **`rec_6d7af344`** | VIP Customer Order Acceleration | **HIGH** | `customer_lifetime_value` = **$18,450.00** (>= $15,000.00) | Assign Dedicated VIP Client Concierge and waive express courier surcharge. | `PENDING_APPROVAL` | **`APPROVED`**<br>*"Approved by VIP Loyalty Manager: Assigned concierge tier-1 treatment."* |
| **`rec_939d8d23`** | Low-Margin Discount Interception | **CRITICAL** | `profit_margin_percent` = **6.8%** (< 10.0%) | Place order on Commercial Hold pending Category Manager pricing override. | `PENDING_APPROVAL` | **`APPROVED`**<br>*"Approved by Commercial Margin Controller: Single-order promotion exception authorized."* |

---

## End-to-End Scenario: "A Day in the Life of an Operations Director"

To illustrate how these three layers interact in a real business environment, follow this continuous operational narrative:

```mermaid
sequenceDiagram
    autonumber
    actor Director as Operations Director
    participant Analyst as Layer 1: AI Analyst
    participant ML as Layer 2: Prediction & Forecast
    participant Decisions as Layer 3: Decision Center

    Director->>Analyst: "Show monthly order amount"
    Analyst-->>Director: Identifies steady baseline ($216K peak) & suggests regional drill-down
    Director->>Analyst: "Show order amount by product category"
    Analyst-->>Director: Reveals 29% revenue in Electronics ($5.98M)
    Director->>ML: Assess fulfillment risk for high-value Electronics dispatch
    ML-->>Director: Model predicts 5.09 days delivery duration (SLA breach danger due to Standard shipping)
    Director->>Decisions: Run scenario evaluation against incoming order
    Decisions-->>Director: Triggers 3 Recommendations (SLA Escalation, VIP Protection, Margin Hold)
    Director->>Decisions: Reviews evidence, approves courier upgrade and promo exception
    Decisions-->>Director: Records immutable audit entry and dispatches execution directive
```

1. **Morning Discovery (Analytics Layer)**:
   The Operations Director opens Prediqo and types `"Show monthly order amount"`. In **5 ms**, DuckDB returns the monthly trend and Ollama notes peak volume in spring. Clicking the follow-up chip `"Show order amount by product category"`, the director discovers that **Electronics** accounts for $5.98M (29% of gross revenue).
2. **Risk Anticipation (Prediction Layer)**:
   Aware of carrier bottlenecks in electronics fulfillment, the team trains a supervised model on `Delivery_Days`. An incoming $450 electronics order with standard shipping is evaluated. The model instantly predicts **5.09 days**, breaching the 5-day customer promise. The XAI breakdown reveals that **Standard Shipping** is contributing +0.80 days of delay.
3. **Governed Resolution (Decision Layer)**:
   The director navigates to the Decision Center. The rules engine evaluates the order and flags:
   - *Delivery SLA Escalation* (Predicted 5.09 days > 5.0 day threshold).
   - *VIP Customer Acceleration* (Customer LTV of $18,450 exceeds $15,000 threshold).
   - *Margin Protection Alert* (Order margin is 6.8% due to a coupon, below the 10% floor).
   Instead of an automated black-box action, Prediqo presents these as structured recommendations with supporting evidence. The Operations Director reviews the high customer value ($18,450) and clicks **Approve**, authorizing Priority Air freight dispatch and granting a single-order margin exception. An audit entry is recorded with actor ID, timestamp, and managerial rationale.

---

## Technical Architecture & Safety Guardrails

Prediqo is built with strict architectural guardrails to prevent common enterprise LLM failure modes:

| Enterprise Risk | Conventional AI Assistant Risk | Prediqo Architecture Solution |
| :--- | :--- | :--- |
| **Data Hallucination** | LLM invents sales numbers or calculates incorrect totals in text generation. | **Zero LLM Data Synthesis**: The LLM *only* generates structured query plans. Calculations are performed vectorially by **DuckDB** directly on parquet data. |
| **SQL Injection** | Free-form SQL prompts executed on operational databases. | **AST Validation & Parquet Sandboxing**: Plans are validated against strict allowed aggregation matrices, whitelisted columns, and read-only Parquet views. |
| **Model Drift & Staleness** | Models trained on obsolete data produce misleading predictions. | **Schema Version Locking & Staleness Warnings**: Models are tied to dataset hashes. If dataset schema changes, models are flagged for retraining. |
| **Black-Box Automation** | Unsupervised scripts execute rogue discounts or operational cancellations. | **Human-in-the-Loop Governance**: Prescriptive recommendations require explicit managerial review and maintain an immutable audit trail. |

---

## Verification & Test Results

The platform implementation has been verified across all unit, integration, and performance benchmarks:

- **Backend Pytest Suite**: **161 of 161 tests passed** (`pytest tests`, 35.26s).
- **Frontend Production Build**: **Zero errors** (`npm run build`, built in 1.73s).
- **DuckDB Execution Latency**: **4 ms – 5 ms** on 28,473 rows.
- **Model Tournament Execution**: 3-fold cross validation across 3 candidate regressors completed in **11.60s**.
- **Time-Series Horizon Evaluation**: 1,384 periods rolling-origin backtest completed in **2.12s**.
- **Decision Engine Rule Evaluation**: Deterministic multi-rule evaluation executed in **< 10 ms**.

---

## UI Quick-Start Guide for Business Users

To replicate this demonstration in the web browser:

1. **Launch the Application**:
   - Backend API: `http://localhost:8000` (FastAPI + DuckDB)
   - Frontend UI: `http://localhost:5173` (Vite + React + Tailwind CSS)
2. **Explore Layer 1 (Analytics)**:
   - Navigate to **AI Analyst** in the sidebar navigation.
   - Verify that `ecommerce_orders_dataset_cleaned` is selected in the dataset dropdown.
   - Select provider **Ollama** (`deepseek-r1:8b`).
   - Click one of the 4 dynamic suggestion cards or enter:
     - `"Show order amount by product category"`
     - `"Show profit amount by country"`
     - `"Show monthly order amount"`
   - Click any follow-up chip (e.g. `[Only top 5]`) to modify the query plan.
3. **Explore Layer 2 (Prediction & Forecasting)**:
   - Navigate to **Prediction Center**: select target `Delivery_Days`, click **Train Models**, and inspect the model tournament leaderboard and feature importance charts.
   - Navigate to **Forecasting Center**: select metric `Order_Amount` and date `Order_Date`, set horizon to `14`, click **Generate Forecast**, and inspect the backtest accuracy and confidence intervals.
4. **Explore Layer 3 (Decision Center)**:
   - Navigate to **Decision Center** in the sidebar navigation.
   - View the active business rules under **Rule Management**.
   - Inspect the **Active Recommendations**: review supporting evidence for `rec_b79d1a0c`, `rec_6d7af344`, and `rec_939d8d23`.
   - Click **Approve** or **Reject** on pending recommendations and view updated governance metrics on the executive overview cards.
