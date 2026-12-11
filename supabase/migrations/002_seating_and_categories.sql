-- Forever Queen Stage 2 — Migration 002
-- Configurable seating zones, relationship categories, tables, and seating placement rules.
-- Zero hardcoded zone names, table counts, or table capacities.

-- 1. Seating Zones (event-scoped)
CREATE TABLE IF NOT EXISTS public.seating_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, slug),
  UNIQUE (event_id, name)
);

-- 2. Relationship / Guest Categories (event-scoped)
CREATE TABLE IF NOT EXISTS public.relationship_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (code ~ '^[a-z0-9]+(?:_[a-z0-9]+)*$'),
  label text NOT NULL CHECK (char_length(btrim(label)) > 0),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, code)
);

-- 3. Seating Tables (event-scoped, strictly bound to same-event zone via composite FK)
CREATE TABLE IF NOT EXISTS public.seating_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  zone_id uuid NOT NULL,
  table_code text NOT NULL CHECK (table_code ~ '^[A-Za-z0-9]+$'),
  label text NOT NULL CHECK (char_length(btrim(label)) > 0),
  capacity integer NOT NULL CHECK (capacity > 0),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, id),
  UNIQUE (event_id, table_code),
  CONSTRAINT fk_seating_tables_zone
    FOREIGN KEY (event_id, zone_id)
    REFERENCES public.seating_zones(event_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_seating_tables_event_zone_sort
  ON public.seating_tables (event_id, zone_id, sort_order, table_code);

-- 4. Category -> Preferred Zone Rules
CREATE TABLE IF NOT EXISTS public.category_zone_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  category_id uuid NOT NULL,
  zone_id uuid NOT NULL,
  priority integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, category_id, zone_id),
  CONSTRAINT fk_category_zone_rules_category
    FOREIGN KEY (event_id, category_id)
    REFERENCES public.relationship_categories(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_category_zone_rules_zone
    FOREIGN KEY (event_id, zone_id)
    REFERENCES public.seating_zones(event_id, id)
    ON DELETE RESTRICT
);

-- 5. Category -> Preferred Table Rules
CREATE TABLE IF NOT EXISTS public.category_table_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  category_id uuid NOT NULL,
  table_id uuid NOT NULL,
  priority integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, category_id, table_id),
  CONSTRAINT fk_category_table_rules_category
    FOREIGN KEY (event_id, category_id)
    REFERENCES public.relationship_categories(event_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_category_table_rules_table
    FOREIGN KEY (event_id, table_id)
    REFERENCES public.seating_tables(event_id, id)
    ON DELETE RESTRICT
);
