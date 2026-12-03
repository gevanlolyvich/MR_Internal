/* Seed 1 data dummy KHUSUS INHERENT.
 * Event punya inherent_score, tetapi after_score = NULL,
 * sehingga hanya muncul di cincin "Inherent" pada dashboard.
 * Jalankan: node scripts/seed-inherent-only.js
 */
const crypto = require('crypto');
const { pool } = require('../src/db/pool');

const YEAR = 2026;
const RISK_CODE = 'RISK-DUMMY-INH-01';

const levelOf = (score) => {
  if (score <= 4) return 'Rendah';
  if (score <= 9) return 'Moderat';
  if (score <= 16) return 'Tinggi';
  return 'Ekstrem';
};

(async () => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[branch]] = await conn.query(
      'SELECT id FROM branches ORDER BY (id = 23) DESC, id ASC LIMIT 1'
    );
    const [[officer]] = await conn.query(
      "SELECT id FROM users WHERE role = 'RISK_OFFICER' ORDER BY id LIMIT 1"
    );
    const [[owner]] = await conn.query(
      "SELECT id FROM users WHERE role = 'RISK_OWNER' ORDER BY id LIMIT 1"
    );
    const [[category]] = await conn.query(
      'SELECT id FROM risk_categories ORDER BY id LIMIT 1'
    );

    if (!branch || !officer || !owner || !category) {
      throw new Error('Master branch/user/category belum tersedia');
    }

    await conn.query('DELETE FROM risk_registers WHERE risk_code = ?', [RISK_CODE]);

    const inherentL = 4;
    const inherentI = 4;
    const inherentScore = inherentL * inherentI; // 16 -> Tinggi
    const residualL = 3;
    const residualI = 3;
    const residualScore = residualL * residualI; // 9 -> Moderat

    const mitigationItems = [
      {
        id: crypto.randomUUID(),
        description: 'Menyusun SOP dan melakukan sosialisasi tindak lanjut',
        follow_up: '',
        instruction: { text: '', note: '', by: null, at: null },
        realization: { note: '', by: null, at: null },
        order: 1,
        documents: [],
        follow_up_status: null,
        mr_note: null,
        follow_up_history: [],
      },
    ];

    const [reg] = await conn.query(
      `INSERT INTO risk_registers
         (risk_code, year, branch_id, risk_officer_id, risk_owner_id, objective, status, current_version, created_by)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        RISK_CODE,
        YEAR,
        branch.id,
        officer.id,
        owner.id,
        'Data dummy inherent saja (belum after mitigation)',
        'DRAFT',
        1,
        officer.id,
      ]
    );

    const [cat] = await conn.query(
      'INSERT INTO risk_register_categories (risk_register_id, category_id, sort_order) VALUES (?,?,?)',
      [reg.insertId, category.id, 0]
    );

    const [ev] = await conn.query(
      `INSERT INTO risk_register_events
         (category_row_id, event_code, name, sort_order,
          inherent_likelihood, inherent_impact, inherent_score,
          control_present, control_adequacy, control_implementation_pct,
          residual_likelihood, residual_impact, residual_score,
          after_likelihood, after_impact, after_score,
          mitigation_items)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        cat.insertId,
        'R-DUMMY-INH-01',
        'Event dummy inherent saja',
        0,
        inherentL,
        inherentI,
        inherentScore,
        'ADA',
        'BELUM_MEMADAI',
        50,
        residualL,
        residualI,
        residualScore,
        null,
        null,
        null,
        JSON.stringify(mitigationItems),
      ]
    );

    await conn.query(
      `INSERT INTO risk_register_causes
         (event_row_id, name, sort_order, severity_description, rp_amount, work_unit)
       VALUES (?,?,?,?,?,?)`,
      [ev.insertId, 'Cause dummy inherent', 0, 'Penurunan layanan', 50000000, 'Operasional']
    );

    await conn.commit();

    console.log('DONE seed inherent-only');
    console.log({
      risk_register_id: reg.insertId,
      risk_code: RISK_CODE,
      inherent: { likelihood: inherentL, impact: inherentI, score: inherentScore, level: levelOf(inherentScore) },
      residual: { likelihood: residualL, impact: residualI, score: residualScore, level: levelOf(residualScore) },
      after: null,
    });
  } catch (err) {
    await conn.rollback();
    console.error('ERR', err.message);
  } finally {
    conn.release();
    await pool.end();
  }
})();
