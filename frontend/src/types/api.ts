export type Store = {
  id: string;
  owner_user_id: string;
  name: string;
  is_active: boolean;
  owner?: { id: string; full_name: string };
  product_count?: number;
};
export type Account = {
  is_guest?: boolean;
  guest_revision?: string;
  id: string;
  full_name: string;
  updated_at?: string;
  email: string;
  role: "user" | "admin";
  is_active: boolean;
};
export type Product = {
  store_id: string;
  source_system?: string | null;
  source_product_id?: string | null;
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  brand: string | null;
  price: string | null;
  original_price?: string | null;
  currency: string;
  quantity_sold: string | null;
  rating_average: string | null;
  review_count: number | null;
  thumbnail_url: string | null;
  observed_at: string | null;
  archived_at?: string | null;
  sales_scope: string;
  sales_label_verified: boolean;
  number_of_images: number | null;
  has_video: boolean | null;
};
export type Category = {
  id: string;
  code: string;
  name: string;
  description: string | null;
};
export type Analysis = {
  priority_score?: string | null;
  run_id?: string | null;
  status_schema_version?: string;
  status_reason?: string | null;
  product_type?: string | null;
  scored_at?: string | null;
  prediction_lower?: string | null;
  prediction_upper?: string | null;
  taxonomy_version?: string | null;
  id: string;
  product_id: string;
  analyzed_by: string | null;
  status: string;
  reference_sold: string | null;
  sales_gap: string | null;
  is_eligible: boolean;
  needs_review: boolean;
  pipeline_version: string;
  model_version: string | null;
  analyzed_at: string;
  input_snapshot_json: Record<string, unknown>;
  comparison_json: Record<string, unknown> | null;
  evidence_json: Record<string, unknown> | null;
  config_json: Record<string, unknown>;
  limitation_note: string | null;
  product: { id: string; name: string };
  analyst: { id: string; full_name: string } | null;
};
export type Guidance = {
  headline: string;
  why: string;
  priority: "now" | "next" | "later" | "reference";
  priority_label: string;
  priority_reason: string;
  effort: string;
  steps: string[];
  template: string | null;
  done_when: string;
  note: string;
};
export type AssistantReply = {
  kind: "answer" | "clarify" | "out_of_scope";
  text: string;
  bullets: string[];
  links: { label: string; href: string }[];
  choices: { product_id: string; label: string }[];
  suggestions: string[];
  product: { id: string; name: string } | null;
};
export type Action = {
  /** Readable task derived on read; absent for manual work. */
  guidance?: Guidance | null;
  origin?: string;
  rule_id?: string | null;
  id: string;
  analysis_id: string;
  type: string;
  title: string;
  description: string | null;
  original_suggestion_json: Record<string, unknown>;
  information_needed: string | null;
  status: string;
  assigned_to: string | null;
  decision_reason: string | null;
  outcome_note: string | null;
  updated_at: string;
  completed_at: string | null;
  due_at: string | null;
};
export type History = {
  id: string;
  event_type: string;
  created_at: string;
  comment: string | null;
  before_json: unknown;
  after_json: unknown;
};
export type List<T> = {
  data: T[];
  pagination: { page: number; limit: number; total: number };
};
export type SystemSummary = {
  accounts: number;
  active_accounts: number;
  stores: number;
  products: number;
  saved_results: number;
  analysis_requests: number | null;
  running_requests: number | null;
  recent: {
    store_id: string;
    store_name: string;
    product_count: number;
    completed_at: string;
  }[];
  versions: {
    model_version: string | null;
    pipeline_version: string;
    taxonomy_version: string | null;
    last_used: string;
  }[];
};
export type WorkspaceSummary = {
  store_name: string | null;
  latest_analyzed_at: string | null;
  proposed_count: number;
  legacy_statuses: string[];
};
export type AnalysisPoint = Pick<Analysis, "id" | "analyzed_at"> & {
  quantity_sold: unknown;
};
export type ProductAnalysis = { analysis: Analysis; actions: Action[] };
export type AnalysisWorkspace = {
  has_analysis: boolean;
  product: (Product & { category_name: string | null }) | null;
  timeline: AnalysisPoint[];
  latest: ProductAnalysis | null;
};
export type CatalogProduct = Pick<
  Product,
  | "id"
  | "store_id"
  | "name"
  | "category_id"
  | "price"
  | "currency"
  | "source_product_id"
  | "thumbnail_url"
  | "quantity_sold"
  | "rating_average"
  | "review_count"
> & {
  latest_status: string | null;
  product_type: string | null;
  action_titles: string[];
};

export type StoreOverview = {
  summary: WorkspaceSummary | null;
  metrics: {
    product_count: number;
    analyzed_product_count: number;
    reference_product_count: number;
    review_product_count: number;
    ml_product_count: number;
    in_progress_count: number;
    pending_review_count: number;
    open_suggestion_count: number;
    status_counts: Record<string, number>;
  } | null;
  categories: { id: string; name: string; count: number }[];
  priority: (Pick<
    Product,
    "id" | "name" | "source_product_id" | "thumbnail_url"
  > & {
    analysis_id: string;
    classification: string | null;
    observed_sold: unknown;
    reference_sold: string | null;
    sales_gap: string | null;
    status: string;
  })[];
  priority_alternates?: StoreOverview["priority"];
  suggestions: (Pick<
    Action,
    "id" | "type" | "status" | "title" | "analysis_id" | "guidance"
  > & {
    product_id: string;
    product_name: string;
    evidence: unknown;
  })[];
};

export type WorkspaceNotifications = {
  declined: {
    product_id: string;
    product_name: string;
    analysis_id: string;
    analyzed_at: string;
    prev_sold: string | null;
    latest_sold: string | null;
    prev_status: string;
    latest_status: string;
  }[];
  pending_reanalysis: {
    product_id: string;
    product_name: string;
    updated_at: string;
    has_analysis: boolean;
  }[];
  completed: {
    analysis_id: string;
    product_id: string;
    product_name: string;
    status: string;
    analyzed_at: string;
    action_count: number;
  }[];
  welcome?: {
    store_name: string;
    created_at: string;
  } | null;
  ml_configured: boolean;
};

export type AdminNotifications = {
  ml_configured: boolean;
  suspended_accounts: number;
  recent_batches: {
    store_id: string;
    store_name: string;
    product_count: number;
    completed_at: string;
  }[];
};
export type Dataset = {
  systemSummary?: SystemSummary;
  stores?: Store[];
  products: Product[];
  categories: Category[];
  analyses: Analysis[];
  actions: Action[];
  accounts: Account[];
};

// Catalog list summaries deliberately omit frozen evidence and action audit payloads.
export type CatalogAnalysis = Pick<
  Analysis,
  "id" | "product_id" | "status" | "product_type" | "analyzed_at"
>;
export type CatalogAction = Pick<Action, "id" | "analysis_id" | "title">;
export type CatalogData = {
  products: Product[];
  categories: Category[];
  analyses: CatalogAnalysis[];
  actions: CatalogAction[];
};
export type CatalogQuery = {
  q: string;
  category_id: string;
  status: string;
  type: string;
  sort: "" | "price" | "sales";
  analysable_only: boolean;
  page: number;
  limit: number;
};
export type CatalogResponse = List<Product> & {
  categories: Category[];
  analyses: CatalogAnalysis[];
  actions: CatalogAction[];
  store: Store;
  facets: { statuses: string[]; types: string[] };
  summary: { total: number; undecided_count: number; proposed_actions: number };
};

export type OverviewAnalysis = Pick<
  Analysis,
  | "id"
  | "product_id"
  | "status"
  | "status_schema_version"
  | "product_type"
  | "priority_score"
  | "reference_sold"
  | "sales_gap"
  | "analyzed_at"
  | "input_snapshot_json"
>;
export type OverviewAction = Pick<
  Action,
  | "id"
  | "analysis_id"
  | "type"
  | "title"
  | "status"
  | "original_suggestion_json"
>;
export type OverviewData = {
  products: Product[];
  analyses: OverviewAnalysis[];
  actions: OverviewAction[];
  categories: Category[];
};
export type OverviewSummary = {
  total: number;
  analyzed_products: number;
  no_reference: number;
  has_ml: boolean;
  last_analysis_at: string | null;
  review_products: number;
  active_actions: number;
  in_progress: number;
  proposed: number;
  global_proposed: number;
  status_counts: Record<string, number>;
  categories: { id: string; name: string; count: number }[];
};
export type OverviewResponse = {
  store: Store;
  data: OverviewData;
  summary: OverviewSummary;
};
export type ProductOption = Pick<Product, "id" | "name">;
export type AnalysisOption = Pick<
  Analysis,
  "id" | "product_id" | "status" | "analyzed_at" | "product"
>;
export type DetailResponse = {
  store: Store;
  proposed_actions: number;
  data: Dataset;
  history: Pick<Analysis, "id" | "product_id" | "status" | "analyzed_at">[];
  history_pagination: List<never>["pagination"];
  actions_pagination: List<never>["pagination"];
};
export type WorkData = {
  products: Product[];
  analyses: Pick<Analysis, "id" | "product_id" | "product">[];
  actions: Action[];
};
export type WorkQuery = {
  q: string;
  status: string;
  type: string;
  page: number;
  limit: number;
};
export type WorkResponse = {
  store: Store;
  data: WorkData;
  pagination: List<never>["pagination"];
  summary: { total: number; states: Record<string, number> };
  facets: { types: string[] };
  filtered_states: Record<string, number>;
};
