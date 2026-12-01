PRAGMA foreign_keys = ON;

CREATE TABLE branches (
    branch_id TEXT PRIMARY KEY NOT NULL,
    postal_code TEXT NOT NULL UNIQUE CHECK (length(postal_code) = 6 AND postal_code NOT GLOB '*[^0-9]*'),
    region_code TEXT NOT NULL,
    region TEXT NOT NULL,
    city TEXT NOT NULL,
    street_address TEXT NOT NULL,
    branch_type TEXT NOT NULL,
    area_m2 INTEGER NOT NULL CHECK (area_m2 > 0),
    heating_source TEXT NOT NULL CHECK (heating_source IN ('district', 'gas')),
    opening_hours TEXT NOT NULL,
    custom_fields JSON NOT NULL DEFAULT '{}' CHECK (json_valid(custom_fields))
);
CREATE TABLE resources (
    resource TEXT PRIMARY KEY NOT NULL,
    label_ru TEXT NOT NULL,
    unit TEXT NOT NULL
);
CREATE TABLE tariffs (
    region_code TEXT NOT NULL,
    resource TEXT NOT NULL REFERENCES resources,
    valid_from TEXT NOT NULL,
    kopecks_per_unit INTEGER NOT NULL CHECK (kopecks_per_unit > 0),
    PRIMARY KEY (region_code, resource, valid_from)
);
CREATE TABLE meters (
    meter_id TEXT PRIMARY KEY NOT NULL,
    branch_id TEXT NOT NULL REFERENCES branches,
    resource TEXT NOT NULL REFERENCES resources,
    verification_due TEXT NOT NULL,
    UNIQUE (branch_id, resource)
);
CREATE TABLE readings (
    meter_id TEXT NOT NULL REFERENCES meters,
    reading_date TEXT NOT NULL,
    value_milli INTEGER NOT NULL CHECK (value_milli >= 0),
    PRIMARY KEY (meter_id, reading_date)
);
CREATE TABLE traffic (
    branch_id TEXT NOT NULL REFERENCES branches,
    period TEXT NOT NULL,
    visitors INTEGER NOT NULL CHECK (visitors >= 0),
    PRIMARY KEY (branch_id, period)
);
CREATE TABLE maintenance (
    task_id TEXT PRIMARY KEY NOT NULL,
    meter_id TEXT NOT NULL REFERENCES meters,
    title TEXT NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('planned','in_progress','done'))
);
-- Эталон для проверки детектора. Представления аналитики эту таблицу не читают.
CREATE TABLE demo_cases (
    meter_id TEXT NOT NULL,
    reading_date TEXT NOT NULL,
    normal_milli INTEGER NOT NULL CHECK (normal_milli >= 0),
    added_milli INTEGER NOT NULL CHECK (added_milli > 0),
    scenario_ru TEXT NOT NULL,
    next_step_ru TEXT NOT NULL,
    PRIMARY KEY (meter_id, reading_date),
    FOREIGN KEY (meter_id, reading_date) REFERENCES readings
);

-- Разница между соседними показаниями на конец календарного месяца.
CREATE VIEW monthly_usage AS
WITH deltas AS (
    SELECT b.branch_id, b.postal_code, b.region_code, b.region, b.city, b.branch_type,
           b.area_m2, m.meter_id, m.resource, u.unit, r.reading_date,
           substr(r.reading_date,1,7) AS period, f.visitors,
           p.value_milli AS previous_milli, r.value_milli AS current_milli,
           r.value_milli - p.value_milli AS quantity_milli,
           (SELECT t.kopecks_per_unit FROM tariffs t
            WHERE t.region_code = b.region_code AND t.resource = m.resource
              AND t.valid_from <= date(r.reading_date,'start of month')
            ORDER BY t.valid_from DESC LIMIT 1) AS rate_kopecks
    FROM readings r
    JOIN readings p ON p.meter_id = r.meter_id
                   AND p.reading_date = date(r.reading_date,'start of month','-1 day')
    JOIN meters m ON m.meter_id = r.meter_id
    JOIN branches b ON b.branch_id = m.branch_id
    JOIN resources u ON u.resource = m.resource
    JOIN traffic f ON f.branch_id = b.branch_id AND f.period = substr(r.reading_date,1,7)
), charges AS (
    SELECT *, (quantity_milli * rate_kopecks + 500) / 1000 AS cost_kopecks FROM deltas
)
SELECT branch_id, postal_code, region_code, region, city, branch_type, area_m2, period,
       reading_date, meter_id, resource, unit, visitors,
       previous_milli / 1000.0 AS previous_reading, current_milli / 1000.0 AS current_reading,
       quantity_milli / 1000.0 AS consumption, rate_kopecks / 100.0 AS tariff_rub,
       cost_kopecks, cost_kopecks / 100.0 AS cost_rub,
       round(quantity_milli / (1000.0 * area_m2), 6) AS consumption_per_m2,
       round(quantity_milli / (1000.0 * nullif(visitors,0)), 6) AS consumption_per_visitor
FROM charges;

-- Средний удельный расход других отделений того же региона и формата.
CREATE VIEW peer_comparison AS
WITH peers AS (
    SELECT u.*,
           count(*) OVER cohort - 1 AS peer_count,
           sum(consumption / area_m2) OVER cohort - consumption / area_m2 AS peer_sum
    FROM monthly_usage u
    WINDOW cohort AS (PARTITION BY period, region_code, branch_type, resource)
), estimates AS (
    SELECT *, area_m2 * peer_sum / peer_count AS expected
    FROM peers WHERE peer_count >= 2 AND peer_sum > 0
)
SELECT branch_id, postal_code, region, branch_type, period, meter_id, resource, unit,
       peer_count, consumption, round(expected, 3) AS expected_consumption,
       round(100.0 * (consumption / expected - 1), 2) AS excess_pct,
       CASE WHEN consumption > 1.2 * expected THEN 1 ELSE 0 END AS is_alert,
       CASE WHEN consumption > 1.2 * expected
            THEN round((consumption - expected) * tariff_rub, 2) ELSE 0.0 END AS potential_saving_rub
FROM estimates;

CREATE VIEW alerts AS SELECT * FROM peer_comparison WHERE is_alert = 1;
