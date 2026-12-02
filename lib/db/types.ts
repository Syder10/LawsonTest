// Hand-written database types matching supabase/migrations.
// (When the Supabase CLI is wired up, `supabase gen types typescript` can
// regenerate this file; until then it is maintained by hand alongside the
// migrations.)
//
// NOTE: row definitions are `type` aliases (object literals), NOT interfaces.
// supabase-js's GenericTable constraint requires `Row extends Record<string,
// unknown>`, which interfaces do not satisfy (no implicit index signature) —
// using them makes every query row resolve to `never`.

export type Shift = "Morning" | "Afternoon" | "Night"
/**
 * `stock` (0008) records every PHYSICAL movement — receipts, invoices, counts,
 * dispatch. `procurement` reads the same data and writes none of it.
 *
 * The two are separate roles because they are separate people: a stock count
 * re-anchors the derived ledger, so letting whoever reads a report also record one
 * means a reporting account can rewrite history. See PRD.md §1.
 */
export type UserRole = "admin" | "manager" | "supervisor" | "procurement" | "stock" | "qc_officer" | "qc_manager"
export type Product = "Bitters" | "Ginger"

// Envelope columns shared by every record row.
type RecordEnvelope = {
  id: string
  date: string
  shift: Shift
  group_number: number | null
  is_part_time?: boolean
  department: string
  supervisor_name: string | null
  remarks: string | null
  user_id: string | null
  created_at: string
  updated_at: string
}

export type ProfileRow = {
  id: string
  email: string | null
  full_name: string | null
  role: UserRole
  department: string | null
  group_number: number | null
  created_at: string
  updated_at: string
}

export type BlowingRow = RecordEnvelope & {
  quantity_received_bags: number
  preforms_used_bags: number
  total_produced: number
  waste_pcs: number
  final_production: number // generated
  bottles_given_out: number
}

export type AlcoholBlendingRow = RecordEnvelope & {
  product: Product | null
  alcohol_transferred_drums: number
  alcohol_transferred_litres: number // generated
  finished_products_transferred_tanks: number
  finished_products_transferred_litres: number // generated
  number_of_staff: number | null
  hourly_work: string | null
}

export type GingerProductionRow = RecordEnvelope & {
  quantity_raw_ginger_bags: number
  quantity_grinded_ginger: number
  alcohol_used_tanks: number
  alcohol_used_litres: number // generated
  finished_product_tanks: number
  finished_product_litres: number // generated
}

export type ExtractionRow = RecordEnvelope & {
  product: Product | null
  tank_number: string | null
  beginning_date: string | null
  time: string | null
  alcohol_percentage: string | null
  expected_maturity_date: string | null
  prepared_by: string | null
}

export type FillingLineRow = RecordEnvelope & {
  product: Product | null
  bottles_wasted: number
  bottles_rejected: number
  total_production: number
  number_of_staff: number | null
  hourly_work: string | null
}

export type PackagingRow = RecordEnvelope & {
  product: Product
  quantity_cartons_produced: number
  number_cartons_wasted: number
  quantity_cartons_loaded: number
  number_of_staff: number | null
  hourly_work: string | null
}

export type ConcentrateAlcoholRow = RecordEnvelope & {
  number_tanks_70: number
  alcohol_used_70_litres: number
  water_70_litres: number
  number_tanks_80: number
  alcohol_used_80_litres: number
  water_80_litres: number
  total_alcohol_used_litres: number // generated
}

// Stock ledger movements. Balances (opening/remaining) are NOT stored — they are
// derived on read via the stock_opening / stock_remaining_asof RPCs. Supervisors
// record only quantity_received / quantity_used.
export type StockRow = RecordEnvelope & {
  material: string
  product: Product | null
  variant: string | null
  quantity_received: number
  quantity_used: number
  destination: string | null
  checked_by: string | null
}

// Management baseline / reconciliation anchor. `variance` (generated) =
// counted_qty − computed_qty (the ledger's snapshot at the count point).
export type StockCountRow = {
  id: string
  date: string
  shift: Shift | null
  material: string
  product: Product | null
  variant: string | null
  counted_qty: number
  computed_qty: number
  variance: number // generated
  kind: "baseline" | "reconciliation"
  note: string | null
  counted_by: string | null
  user_id: string | null
  created_at: string
}

export type NoWorkRow = {
  id: string
  date: string
  shift: Shift
  group_number: number | null
  department: string
  supervisor_name: string | null
  reason: string
  user_id: string | null
  created_at: string
}

export type ConsumableStockRow = {
  id: string
  material: string
  product: Product | null
  remaining_pcs: number
  total_received_pcs: number
  total_used_pcs: number
  last_updated_at: string
}

export type RawMaterialReceivedRow = {
  id: string
  user_id: string | null
  received_by: string | null
  date: string
  material_type:
    | "tax_stamp"
    | "carton_bitters"
    | "carton_ginger"
    | "seal_tape"
    | "hair_net"
    | "nose_mask"
    | "gloves"
  stamp_boxes: number
  stamp_total_coils: number
  stamp_total_pcs: number
  carton_total_pcs: number
  ppe_boxes_in: number
  ppe_pcs_in: number
  ppe_given_out: number
  ppe_given_unit: string
  ppe_given_pcs: number
  ppe_given_to: string | null
  remarks: string | null
  created_at: string
  /**
   * The invoice line this delivery was billed under (0008). NULL is normal and must
   * stay recordable — goods arrive before paperwork, and an invoice's deletion sets
   * this back to null rather than removing the fact that goods arrived.
   */
  invoice_line_id: string | null
}

// ── Supplier invoices (0008) ────────────────────────────────────────────────

/**
 * An invoice HEADER as the supplier's document states it.
 *
 * `declared_total` is what the document says, which may legitimately differ from the
 * sum of `invoice_lines.line_total`: real invoices carry freight, tax and discounts
 * the line model does not represent. That mismatch is WARNED about in the UI and
 * never blocked — refusing a real document makes users type a fake total, at which
 * point the record is worthless. See PRD.md FR-9.
 */
export type InvoiceRow = {
  id: string
  supplier: string
  invoice_number: string
  invoice_date: string
  /** ISO 4217, three upper-case letters. Stored beside the amount — a bare number is not a price. */
  currency: string
  declared_total: number | null
  remarks: string | null
  recorded_by: string | null
  user_id: string | null
  created_at: string
  updated_at: string
}

/**
 * One line of an invoice. `material_type` is free text, not a constrained material
 * code: an invoice may carry freight, a spare part or a service line, none of which
 * is a stock material. The constrained code lives on the receipt that links here.
 */
export type InvoiceLineRow = {
  id: string
  invoice_id: string
  material_type: string
  description: string | null
  quantity: number
  unit: string
  unit_cost: number
  line_total: number // generated: quantity × unit_cost
  display_order: number
  created_at: string
}

// ── Dispatch: the outbound delivery log (0008) ───────────────────────────────

/**
 * One outbound load: which vehicle, which driver, to where, under which waybill.
 *
 * Dated by the day the shift STARTED, like every other record in this schema — use
 * `shiftDateFor()`, never `new Date()`.
 *
 * DELIBERATELY NOT wired into the finished-goods balance, and there is no variance
 * report. `finished_goods_stock()` keeps deriving from
 * `packaging_daily_records.quantity_cartons_loaded`; this log sits beside it. The two
 * may differ and nothing flags it — that is the decision (PRD.md §3.3), asserted in
 * supabase/tests/06_stock_separation.sql so it cannot be "fixed" silently.
 */
export type DispatchRow = {
  id: string
  date: string
  shift: Shift
  vehicle_reg: string
  driver_name: string
  destination: string
  /** The document number the business searches by. Unique where present, many nulls allowed. */
  waybill_number: string | null
  released_by: string | null
  remarks: string | null
  /** Who the load was for, as the dispatcher wrote it (0018). Optional. */
  details: string | null
  user_id: string | null
  created_at: string
  updated_at: string
}

/** Cartons per product on one load. `cartons > 0`; one line per product per dispatch. */
export type DispatchLineRow = {
  id: string
  dispatch_id: string
  product: Product
  cartons: number
  created_at: string
}

/** Physical finished-goods returns, in cartons. Each movement adds to on hand. */
export type ProductReturnRow = {
  id: string
  date: string
  shift: Shift
  product: Product
  cartons: number
  repack_cartons: number
  spoilage_cartons: number
  returned_from: string | null
  driver_name: string | null
  vehicle_reg: string | null
  remarks: string | null
  received_by: string | null
  user_id: string | null
  created_at: string
}

export type DonationRow = {
  id: string
  date: string
  shift: Shift
  product: Product
  cartons: number
  recipient: string
  remarks: string | null
  user_id: string | null
  created_at: string
}

export type QcStatus =
  | "in_range"
  | "below_range"
  | "above_range"
  | "out_of_range"
  | "standard_not_configured"
  | "not_evaluated"
  | "incomplete"

export type QcCategory = "water" | "product" | "raw_materials"

export type QcStandardRow = {
  id: string
  record_type: string
  parameter_key: string
  parameter_label: string
  unit: string | null
  lower_limit: number | null
  upper_limit: number | null
  is_inclusive: boolean
  expression: string | null
  effective_from: string
  effective_to: string | null
  is_active: boolean
  created_by: string | null
  created_at: string
}

export type QcStandardChangeRow = {
  id: string
  standard_id: string
  previous_values: Record<string, unknown> | null
  new_values: Record<string, unknown>
  reason: string
  changed_by: string | null
  created_at: string
}

export type QcRecordRow = {
  id: string
  record_reference: string
  category: QcCategory
  record_type: string
  test_date: string
  test_time: string
  day_name: string | null
  batch_no: string | null
  product_name: string | null
  supplier: string | null
  origin: string | null
  checked_by: string | null
  record_status: QcStatus
  parameters: Record<string, unknown>
  submitted_by: string
  user_id: string | null
  created_at: string
  updated_at: string
}

export type QcRecordResultRow = {
  id: string
  qc_record_id: string
  parameter_key: string
  parameter_label: string
  numeric_value: number | null
  text_value: string | null
  unit: string | null
  standard_id: string | null
  evaluated_status: QcStatus
  evaluation_note: string | null
  evaluated_at: string
}

export type QcRecordAmendmentRow = {
  id: string
  qc_record_id: string
  field_name: string
  old_value: string | null
  new_value: string
  reason: string
  amended_by: string | null
  amended_at: string
}

export type SupervisorStreakRow = {
  user_id: string
  current_streak: number
  longest_streak: number
  last_shift_date: string | null
  last_shift_type: Shift | null
  updated_at: string
}

export type SupervisorBadgeRow = {
  id: string
  user_id: string
  badge_type: string
  earned_at: string
}

export type DepartmentRow = {
  name: string
  code: string
  num_groups: number
  display_order: number
}

export type HerbTypeRow = {
  name: string
  created_at: string
}

export type StockMaterialRow = {
  code: string
  name: string
  unit: string
  tracks_product: boolean
  is_herb: boolean
  display_order: number
}

export type ConsumableMaterialRow = {
  code: string
  name: string
  unit: string
  pcs_per_box: number | null
  pcs_per_coil: number | null
  has_product: boolean
  has_given_out: boolean
  display_order: number
}

/**
 * Singleton settings row (0006). `id` is always true — the table has a CHECK that
 * enforces it, so the app reads and writes the one row rather than a collection.
 */
export type AppSettingsRow = {
  id: boolean
  cartons_per_shift_bitters: number
  cartons_per_shift_ginger: number
  shifts_per_day: number
  waste_allowance_pct: number
  alcohol_drums_per_day: number
  // Conversions (0007). Every number that feeds a calculation; the unit WORDS stay in
  // code because entry-form labels — which key submissions — are built from them.
  bottles_per_carton: number
  bottle_litres: number
  caps_per_bottle: number
  labels_per_bottle: number
  stamps_per_bottle: number
  preforms_per_bottle: number
  drum_litres: number
  gallon_litres: number
  tank_litres: number
  rambo_litres: number
  caps_pcs_per_box: number
  label_pcs_per_roll: number
  preform_pcs_per_bag: number
  stamp_pcs_per_coil: number
  stamp_coils_per_box: number
  tape_pcs_per_box: number
  hairnet_packs_per_box: number
  nosemask_packs_per_box: number
  gloves_packs_per_box: number
  updated_at: string
  updated_by: string | null
}

/** One ingredient of one product's per-carton recipe (0007). */
export type ProductRecipeRow = {
  product: Product
  ingredient: string
  label: string
  litres_per_carton: number
  display_order: number
}

export type PackagingBomRow = {
  product: Product
  stamps_per_carton: number
  cartons_per_carton: number
}

// Helper to describe a table for the generic supabase-js Database type.
// Relationships is required by supabase-js's GenericTable constraint; we don't
// use embedded-resource typing here, so it's an empty tuple.
type T<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" }
  public: {
    Tables: {
      profiles: T<ProfileRow>
      departments: T<DepartmentRow>
      herb_types: T<HerbTypeRow>
      stock_materials: T<StockMaterialRow>
      consumable_materials: T<ConsumableMaterialRow>
      packaging_bom: T<PackagingBomRow>
      app_settings: T<AppSettingsRow>
      product_recipes: T<ProductRecipeRow>
      blowing_daily_records: T<BlowingRow>
      alcohol_blending_daily_records: T<AlcoholBlendingRow>
      ginger_production_records: T<GingerProductionRow>
      extraction_monitoring_records: T<ExtractionRow>
      filling_line_daily_records: T<FillingLineRow>
      packaging_daily_records: T<PackagingRow>
      concentrate_alcohol_records: T<ConcentrateAlcoholRow>
      stock_records: T<StockRow>
      stock_counts: T<StockCountRow>
      no_work_records: T<NoWorkRow>
      consumable_stock: T<ConsumableStockRow>
      raw_materials_received: T<RawMaterialReceivedRow>
      invoices: T<InvoiceRow>
      invoice_lines: T<InvoiceLineRow>
      dispatches: T<DispatchRow>
      dispatch_lines: T<DispatchLineRow>
      product_returns: T<ProductReturnRow>
      donations: T<DonationRow>
      qc_standards: T<QcStandardRow>
      qc_standard_changes: T<QcStandardChangeRow>
      qc_records: T<QcRecordRow>
      qc_record_results: T<QcRecordResultRow>
      qc_record_amendments: T<QcRecordAmendmentRow>
      supervisor_streaks: T<SupervisorStreakRow>
      supervisor_badges: T<SupervisorBadgeRow>
    }
    Views: Record<string, never>
    Functions: {
      // Balance carried INTO (p_date, p_shift) — the opening for that shift.
      stock_opening: {
        Args: {
          p_material: string
          p_date: string
          p_shift: Shift
          p_product?: Product | null
          p_variant?: string | null
        }
        Returns: number
      }
      // Current remaining as of end of p_date.
      stock_remaining_asof: {
        Args: {
          p_material: string
          p_date: string
          p_product?: Product | null
          p_variant?: string | null
        }
        Returns: number
      }
      // Per-shift ledger rows with running opening/remaining.
      stock_ledger: {
        Args: {
          p_material: string
          p_from: string
          p_to: string
          p_product?: Product | null
          p_variant?: string | null
        }
        Returns: {
          date: string
          shift: Shift
          received: number
          used: number
          opening: number
          remaining: number
        }[]
      }
      // Record a baseline/reconciliation count; returns the inserted row.
      record_stock_count: {
        Args: {
          p_material: string
          p_date: string
          p_counted: number
          p_shift?: Shift | null
          p_product?: Product | null
          p_variant?: string | null
          p_kind?: "baseline" | "reconciliation"
          p_note?: string | null
        }
        Returns: StockCountRow
      }
      finished_goods_stock: {
        Args: Record<string, never>
        Returns: { product: Product; available: number; total_produced: number; total_loaded: number }[]
      }
      product_return_totals: {
        Args: { p_from: string; p_to: string }
        Returns: { product: Product; cartons: number }[]
      }
      // Replaces the recipes for the products in the payload, in ONE transaction, so
      // the deferred carton-fills check judges the final state rather than a half-
      // applied edit. Admin only (checked inside, since SECURITY DEFINER skips RLS).
      save_recipes: {
        Args: { payload: ProductRecipeRow[] }
        Returns: ProductRecipeRow[]
      }

      // ── 0008: stock separation ──────────────────────────────────────────
      // Both write RPCs exist because their rule spans more than one statement, and
      // over the Data API a header insert followed by a lines insert is TWO
      // transactions — a failure between them leaves a header with no lines.

      /** Insert a dispatch and its product lines atomically. Gated to can_write_stock(). */
      record_dispatch: {
        Args: {
          p_date: string
          p_shift: Shift
          p_vehicle: string
          p_driver: string
          p_destination: string
          /** [{ product, cartons }] — zero-carton entries are skipped, all-zero is rejected. */
          p_lines: { product: Product; cartons: number }[]
          p_waybill?: string | null
          p_remarks?: string | null
          /** Who the load was for (customer / float team). Blank is stored as NULL (0018). */
          p_details?: string | null
        }
        Returns: DispatchRow
      }

      /** Insert an invoice and its lines atomically. Gated to can_write_stock(). */
      record_invoice: {
        Args: {
          p_supplier: string
          p_invoice_number: string
          p_invoice_date: string
          p_lines: {
            material_type: string
            description?: string | null
            quantity: number
            unit: string
            unit_cost: number
          }[]
          p_currency?: string
          /** What the document declares. NOT validated against the line sum — see FR-9. */
          p_declared_total?: number | null
          p_remarks?: string | null
        }
        Returns: InvoiceRow
      }

      /** Cartons dispatched per product in a window. SECURITY INVOKER — caller's RLS applies. */
      dispatch_totals: {
        Args: { p_from: string; p_to: string }
        Returns: { product: Product; cartons: number; loads: number }[]
      }

      /** Cartons dispatched grouped by vehicle, driver or destination (whitelisted). */
      dispatch_breakdown: {
        Args: { p_from: string; p_to: string; p_dimension: "vehicle" | "driver" | "destination" }
        Returns: { label: string; cartons: number; loads: number }[]
      }

      /**
       * Cartons produced per day/month/year (0016). NULL bounds are unbounded.
       * numeric arrives as a STRING over PostgREST — coerce via periodTotalsFrom().
       */
      cartons_produced_by_period: {
        Args: { p_from: string | null; p_to: string | null; p_grain: "day" | "month" | "year" }
        Returns: {
          period: string
          bitters: number | string
          ginger: number | string
          total: number | string
          first_date: string | null
          last_date: string | null
        }[]
      }

      /**
       * Finished-goods balance per product through p_date inclusive (NULL = all):
       * produced − dispatched + returned − spoiled − donated (0017). numeric
       * arrives as a STRING over PostgREST — Number() every field.
       */
      finished_goods_balance_asof: {
        Args: { p_date: string | null }
        Returns: {
          product: Product
          produced: number | string
          dispatched: number | string
          returned: number | string
          spoiled: number | string
          donated: number | string
          available: number | string
        }[]
      }

      /** Cartons produced per shift × crew (0016). Coerce via crewTotalsFrom(). */
      cartons_produced_by_crew: {
        Args: { p_from: string | null; p_to: string | null }
        Returns: {
          shift: Shift
          crew: string
          bitters: number | string
          ginger: number | string
          total: number | string
        }[]
      }
    }
    Enums: {
      shift_type: Shift
      user_role: UserRole
      product_type: Product
    }
  }
}
