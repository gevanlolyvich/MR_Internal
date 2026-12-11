const { query } = require('../../db/pool');
const { STATUS, STATUS_LABEL, FOLLOW_UP_STATUS } = require('../../config/status');
const { ROLES } = require('../../config/roles');
const { getTolerance, getLevels } = require('../../utils/riskLevel');
const ApiError = require('../../utils/ApiError');

const SCORE_SUB = {
  inherent: `(SELECT MAX(e.inherent_score) FROM risk_register_categories c
        JOIN risk_register_events e ON e.category_row_id = c.id
       WHERE c.risk_register_id = rr.id)`,
  residual: `(SELECT MAX(e.residual_score) FROM risk_register_categories c
        JOIN risk_register_events e ON e.category_row_id = c.id
       WHERE c.risk_register_id = rr.id)`,
  after: `(SELECT MAX(e.after_score) FROM risk_register_categories c
        JOIN risk_register_events e ON e.category_row_id = c.id
       WHERE c.risk_register_id = rr.id)`,
};

const scopeWhere = (user) => {
  if (user.role === ROLES.RISK_OFFICER) return ['rr.risk_officer_id = ?', [user.id]];
  if (user.role === ROLES.RISK_OWNER) return ['rr.risk_owner_id = ?', [user.id]];
  return ['', []];
};

const parseMitigationItems = (raw) => {
  let items = raw;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  return Array.isArray(items) ? items : [];
};

const COUNTER_ORDER = [
  'waiting_owner',
  'waiting_mr_instruction',
  'waiting_officer_followup',
  'waiting_mr',
];

const COUNTER_META = {
  waiting_owner: {
    status: STATUS.WAITING_OWNER_APPROVAL,
    label: STATUS_LABEL[STATUS.WAITING_OWNER_APPROVAL],
    description: 'Register menunggu approval Risk Owner sebelum instruksi MR.',
  },
  waiting_mr_instruction: {
    status: STATUS.WAITING_MR_INSTRUCTION,
    label: STATUS_LABEL[STATUS.WAITING_MR_INSTRUCTION],
    description: 'Owner telah menyetujui; MR memberi instruksi per item mitigasi.',
  },
  waiting_officer_followup: {
    status: STATUS.WAITING_OFFICER_FOLLOWUP,
    label: STATUS_LABEL[STATUS.WAITING_OFFICER_FOLLOWUP],
    description: 'Officer mengisi realisasi dan mengunggah bukti tindak lanjut.',
  },
  waiting_mr: {
    status: STATUS.WAITING_MR_APPROVAL,
    label: STATUS_LABEL[STATUS.WAITING_MR_APPROVAL],
    description: 'MR menilai tiap item: Sesuai / Selesai, Belum Sesuai, atau Belum Ditindaklanjuti.',
  },
};

const getDashboard = async (user) => {
  const [scopeSql, scopeParams] = scopeWhere(user);
  const where = scopeSql ? `WHERE ${scopeSql}` : '';

  const [totals] = await query(
    `SELECT
        COUNT(*) AS total_risk,
        SUM(rr.status = '${STATUS.APPROVED}') AS active_risk,
        SUM(rr.status = '${STATUS.WAITING_OWNER_APPROVAL}') AS waiting_owner,
        SUM(rr.status = '${STATUS.WAITING_MR_INSTRUCTION}') AS waiting_mr_instruction,
        SUM(rr.status = '${STATUS.WAITING_OFFICER_FOLLOWUP}') AS waiting_officer_followup,
        SUM(rr.status = '${STATUS.WAITING_MR_APPROVAL}') AS waiting_mr,
        SUM(rr.status IN ('${STATUS.REJECTED_BY_OWNER}','${STATUS.REJECTED_BY_MR}')) AS rejected_risk,
        SUM(rr.status = '${STATUS.DRAFT}') AS draft_risk
       FROM risk_registers rr ${where}`,
    scopeParams
  );

  // Distribusi level berdasarkan Risk After Mitigation.
  // Derived table menghitung MAX(after_score) per register agar kompatibel dengan
  // TiDB Cloud (yang belum mendukung subquery di kondisi JOIN ... ON).
  const [levels] = await query(
    `SELECT lm.min_score, lm.max_score, lm.level, lm.color, COUNT(s.risk_id) AS total
       FROM risk_level_master lm
       LEFT JOIN (
         SELECT rr.id AS risk_id, MAX(e.after_score) AS after_score
           FROM risk_registers rr
           LEFT JOIN risk_register_categories c ON c.risk_register_id = rr.id
           LEFT JOIN risk_register_events e ON e.category_row_id = c.id
           ${where}
          GROUP BY rr.id
       ) s ON s.after_score BETWEEN lm.min_score AND lm.max_score
      GROUP BY lm.min_score, lm.max_score, lm.level, lm.color
      ORDER BY lm.min_score ASC`,
    scopeParams
  );

  const levelMap = {};
  let high = 0;
  let extreme = 0;
  let moderate = 0;
  let low = 0;
  levels.forEach((l) => {
    levelMap[l.level] = Number(l.total);
    if (l.level === 'Tinggi') high = Number(l.total);
    if (l.level === 'Ekstrem') extreme = Number(l.total);
    if (l.level === 'Moderat') moderate = Number(l.total);
    if (l.level === 'Rendah') low = Number(l.total);
  });

  const [byCategory] = await query(
    `SELECT rc.name AS label, COUNT(DISTINCT rr.id) AS total
       FROM risk_registers rr
       JOIN risk_register_categories c ON c.risk_register_id = rr.id
       JOIN risk_categories rc ON rc.id = c.category_id
       ${scopeSql ? `WHERE ${scopeSql}` : ''}
      GROUP BY rc.id, rc.name
      ORDER BY total DESC`,
    scopeParams
  );

  const [byBranch] = await query(
    `SELECT b.name AS label, COUNT(DISTINCT rr.id) AS total
       FROM risk_registers rr
       JOIN branches b ON b.id = rr.branch_id
       ${where}
      GROUP BY b.id, b.name
      ORDER BY total DESC
      LIMIT 15`,
    scopeParams
  );

  const [byStatus] = await query(
    `SELECT rr.status AS label, COUNT(*) AS total
       FROM risk_registers rr
       ${where}
      GROUP BY rr.status`,
    scopeParams
  );

  const [byYear] = await query(
    `SELECT rr.year AS label, COUNT(*) AS total
       FROM risk_registers rr
       ${where}
      GROUP BY rr.year
      ORDER BY rr.year ASC`,
    scopeParams
  );

  const [eventRows] = await query(
    `SELECT e.mitigation_items, e.inherent_score, e.after_score
       FROM risk_register_events e
       JOIN risk_register_categories c ON c.id = e.category_row_id
       JOIN risk_registers rr ON rr.id = c.risk_register_id
       ${where}`,
    scopeParams
  );

  let totalItems = 0;
  let doneItems = 0;
  let totalEvents = 0;
  let inherentEvents = 0;
  let afterEvents = 0;
  let statusSesuai = 0;
  let statusBelumSesuai = 0;
  let statusBelumDitindaklanjuti = 0;
  let statusBelumDitanggapi = 0;
  const byLevelInherentEvents = levels.map((l) => ({ label: l.level, value: 0, color: l.color }));
  const byLevelAfterEvents = levels.map((l) => ({ label: l.level, value: 0, color: l.color }));
  const scoreToLevel = (score) => levels.find((l) => score >= l.min_score && score <= l.max_score);

  eventRows.forEach((row) => {
    totalEvents += 1;

    parseMitigationItems(row.mitigation_items).forEach((item) => {
      totalItems += 1;
      const realized = Boolean(String(item?.realization?.note || '').trim());
      if (realized || item?.follow_up_status === FOLLOW_UP_STATUS.SELESAI) doneItems += 1;

      switch (item?.follow_up_status) {
        case FOLLOW_UP_STATUS.SELESAI:
          statusSesuai += 1;
          break;
        case FOLLOW_UP_STATUS.BELUM_MEMADAI:
          statusBelumSesuai += 1;
          break;
        case FOLLOW_UP_STATUS.TIDAK_DAPAT_DITINDAKLANJUTI:
          statusBelumDitindaklanjuti += 1;
          break;
        default:
          statusBelumDitanggapi += 1;
      }
    });

    const inhScore = row.inherent_score === null || row.inherent_score === undefined ? null : Number(row.inherent_score);
    const aftScore = row.after_score === null || row.after_score === undefined ? null : Number(row.after_score);

    if (aftScore !== null) {
      afterEvents += 1;
      const lvl = scoreToLevel(aftScore);
      if (lvl) {
        const target = byLevelAfterEvents.find((x) => x.label === lvl.level);
        if (target) target.value += 1;
      }
    } else {
      inherentEvents += 1;
      if (inhScore !== null) {
        const lvl = scoreToLevel(inhScore);
        if (lvl) {
          const target = byLevelInherentEvents.find((x) => x.label === lvl.level);
          if (target) target.value += 1;
        }
      }
    }
  });
  const afterEventPct = totalEvents ? Math.round((afterEvents / totalEvents) * 100) : 0;
  const inherentEventPct = totalEvents ? 100 - afterEventPct : 0;
  const afterPct = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;
  const inherentPct = 100 - afterPct;
  const itemPct = (n) => (totalItems ? Math.round((n / totalItems) * 100) : 0);
  const statusBreakdown = [
    {
      key: FOLLOW_UP_STATUS.SELESAI,
      label: 'Sesuai',
      value: statusSesuai,
      pct: itemPct(statusSesuai),
      color: '#16a34a',
    },
    {
      key: FOLLOW_UP_STATUS.BELUM_MEMADAI,
      label: 'Belum Sesuai',
      value: statusBelumSesuai,
      pct: itemPct(statusBelumSesuai),
      color: '#f59e0b',
    },
    {
      key: FOLLOW_UP_STATUS.TIDAK_DAPAT_DITINDAKLANJUTI,
      label: 'Belum Ditindaklanjuti',
      value: statusBelumDitindaklanjuti,
      pct: itemPct(statusBelumDitindaklanjuti),
      color: '#f97316',
    },
    {
      key: 'BELUM_DITANGGAPI_MR',
      label: 'Belum Ditanggapi oleh MR',
      value: statusBelumDitanggapi,
      pct: itemPct(statusBelumDitanggapi),
      color: '#3b82f6',
    },
  ];

  const tolerance = await getTolerance();

  const [exceedRows] = await query(
    `SELECT COUNT(*) AS total
       FROM risk_registers rr
      ${scopeSql ? `WHERE ${scopeSql} AND` : 'WHERE'} ${SCORE_SUB.after} > ?`,
    [...scopeParams, tolerance.max_score]
  );
  const [withinRows] = await query(
    `SELECT COUNT(*) AS total
       FROM risk_registers rr
      ${scopeSql ? `WHERE ${scopeSql} AND` : 'WHERE'} ${SCORE_SUB.after} <= ?`,
    [...scopeParams, tolerance.max_score]
  );

  const workflow = {
    order: COUNTER_ORDER,
    steps: COUNTER_ORDER.map((key) => ({
      key,
      ...COUNTER_META[key],
      total: Number(totals[0][key] || 0),
    })),
  };

  return {
    status_labels: STATUS_LABEL,
    workflow,
    cards: {
      total_risk: Number(totals[0].total_risk),
      active_risk: Number(totals[0].active_risk || 0),
      waiting_owner: Number(totals[0].waiting_owner || 0),
      waiting_mr_instruction: Number(totals[0].waiting_mr_instruction || 0),
      waiting_officer_followup: Number(totals[0].waiting_officer_followup || 0),
      waiting_mr: Number(totals[0].waiting_mr || 0),
      rejected_risk: Number(totals[0].rejected_risk || 0),
      draft_risk: Number(totals[0].draft_risk || 0),
      high_risk: high,
      extreme_risk: extreme,
      moderate_risk: moderate,
      low_risk: low,
      within_tolerance: Number(withinRows[0].total),
      exceeds_tolerance: Number(exceedRows[0].total),
    },
    mitigation_progress: {
      total_events: totalEvents,
      after_events: afterEvents,
      inherent_events: inherentEvents,
      total_items: totalItems,
      done_items: doneItems,
      after_pct: afterEventPct,
      inherent_pct: inherentEventPct,
      item_after_pct: afterPct,
      item_inherent_pct: inherentPct,
      status_breakdown: statusBreakdown,
      sesuai_pct: itemPct(statusSesuai),
    },
    charts: {
      by_category: byCategory.map((r) => ({ label: r.label, value: Number(r.total) })),
      by_branch: byBranch.map((r) => ({ label: r.label, value: Number(r.total) })),
      by_level: levels.map((r) => ({ label: r.level, value: Number(r.total), color: r.color })),
      by_level_inherent_events: byLevelInherentEvents,
      by_level_after_events: byLevelAfterEvents,
      by_status: byStatus.map((r) => ({
        label: STATUS_LABEL[r.label] || r.label,
        status: r.label,
        value: Number(r.total),
      })),
      by_year: byYear.map((r) => ({ label: String(r.label), value: Number(r.total) })),
    },
    tolerance: { max_score: tolerance.max_score, note: tolerance.note },
  };
};

const toScore = (value) => (value === null || value === undefined ? null : Number(value));

const levelOfScore = (levels, score) => {
  if (score === null) return { score: null, level: '-', color: '#94a3b8' };
  const found = levels.find((l) => score >= l.min_score && score <= l.max_score);
  return found
    ? { score, level: found.level, color: found.color }
    : { score, level: 'Tidak Diketahui', color: '#94a3b8' };
};

const FOLLOW_UP_DETAIL_LABEL = {
  [FOLLOW_UP_STATUS.SELESAI]: 'Sesuai',
  [FOLLOW_UP_STATUS.BELUM_MEMADAI]: 'Belum Sesuai',
  [FOLLOW_UP_STATUS.TIDAK_DAPAT_DITINDAKLANJUTI]: 'Belum Ditindaklanjuti',
  BELUM_DITANGGAPI_MR: 'Belum Ditanggapi oleh MR',
};

/**
 * Detail event untuk drill-down cincin Inherent / After Mitigation, atau
 * rincian item mitigasi berdasarkan status tindak lanjut (mode=status).
 */
const getEventDetails = async (user, { mode, level, status }) => {
  const isStatusMode = mode === 'status';
  if (!isStatusMode && !['inherent', 'after'].includes(mode)) {
    throw ApiError.badRequest('Mode tidak valid (inherent / after / status)');
  }

  const levels = await getLevels();
  let target = null;
  if (isStatusMode) {
    if (!Object.prototype.hasOwnProperty.call(FOLLOW_UP_DETAIL_LABEL, status)) {
      throw ApiError.badRequest('Status tindak lanjut tidak valid');
    }
  } else {
    if (!level) throw ApiError.badRequest('Level wajib dipilih');
    target = levels.find((l) => l.level === level);
    if (!target) throw ApiError.badRequest('Level tidak dikenal');
  }

  const [scopeSql, scopeParams] = scopeWhere(user);
  const params = [];
  const conds = [];

  if (!isStatusMode) {
    if (mode === 'inherent') {
      conds.push('e.after_score IS NULL');
      conds.push('e.inherent_score BETWEEN ? AND ?');
      params.push(target.min_score, target.max_score);
    } else {
      conds.push('e.after_score IS NOT NULL');
      conds.push('e.after_score BETWEEN ? AND ?');
      params.push(target.min_score, target.max_score);
    }
  }
  if (scopeSql) {
    conds.push(scopeSql);
    params.push(...scopeParams);
  }

  const [rows] = await query(
    `SELECT rr.id AS register_id, rr.risk_code,
            rc.name AS category_name,
            e.id AS event_id, e.event_code, e.name AS event_name,
            e.inherent_likelihood, e.inherent_impact, e.inherent_score,
            e.control_present, e.control_adequacy, e.control_implementation_pct, e.control_notes,
            e.residual_likelihood, e.residual_impact, e.residual_score,
            e.after_likelihood, e.after_impact, e.after_score,
            e.mitigation_items
       FROM risk_register_events e
       JOIN risk_register_categories c ON c.id = e.category_row_id
       JOIN risk_registers rr ON rr.id = c.risk_register_id
       JOIN risk_categories rc ON rc.id = c.category_id
      ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
      ORDER BY rc.name ASC, rr.risk_code ASC, e.sort_order ASC, e.id ASC`,
    params
  );

  const eventIds = rows.map((r) => r.event_id);
  let causes = [];
  if (eventIds.length) {
    [causes] = await query(
      `SELECT event_row_id, name
         FROM risk_register_causes
        WHERE event_row_id IN (${eventIds.map(() => '?').join(',')})
        ORDER BY sort_order ASC, id ASC`,
      eventIds
    );
  }

  if (isStatusMode) {
    const data = [];
    rows.forEach((r) => {
      const inherent = levelOfScore(levels, toScore(r.inherent_score));
      const residual = levelOfScore(levels, toScore(r.residual_score));
      const after = levelOfScore(levels, toScore(r.after_score));
      parseMitigationItems(r.mitigation_items).forEach((item) => {
        const itemStatus = item?.follow_up_status || null;
        const statusKey = itemStatus || 'BELUM_DITANGGAPI_MR';
        if (statusKey !== status) return;
        data.push({
          register_id: r.register_id,
          risk_code: r.risk_code,
          category_name: r.category_name,
          event_code: r.event_code || '-',
          event_name: r.event_name,
          inherent: {
            likelihood: toScore(r.inherent_likelihood),
            impact: toScore(r.inherent_impact),
            ...inherent,
          },
          residual: {
            likelihood: toScore(r.residual_likelihood),
            impact: toScore(r.residual_impact),
            ...residual,
          },
          control: {
            present: r.control_present,
            adequacy: r.control_adequacy,
            implementation: toScore(r.control_implementation_pct),
            notes: r.control_notes || '',
          },
          risk_treatment: item?.description || '',
          after:
            r.after_score === null || r.after_score === undefined
              ? null
              : {
                  likelihood: toScore(r.after_likelihood),
                  impact: toScore(r.after_impact),
                  ...after,
                },
          follow_up:
            item?.realization?.note || item?.instruction?.text || item?.follow_up || item?.description || '',
          instruction: item?.instruction?.text || item?.follow_up || '',
          realization: item?.realization?.note || '',
          mr_note: item?.mr_note || '',
          status: itemStatus,
          status_label: FOLLOW_UP_DETAIL_LABEL[statusKey],
          item_id: item?.id || null,
        });
      });
    });
    return { mode, status, total: data.length, data };
  }

  const data = rows.map((r) => {
    const inherent = levelOfScore(levels, toScore(r.inherent_score));
    const residual = levelOfScore(levels, toScore(r.residual_score));
    const after = levelOfScore(levels, toScore(r.after_score));
    return {
      register_id: r.register_id,
      risk_code: r.risk_code,
      category_name: r.category_name,
      event_code: r.event_code || '-',
      event_name: r.event_name,
      causes: causes.filter((c) => c.event_row_id === r.event_id).map((c) => c.name),
      inherent: {
        likelihood: toScore(r.inherent_likelihood),
        impact: toScore(r.inherent_impact),
        ...inherent,
      },
      control: {
        present: r.control_present,
        adequacy: r.control_adequacy,
        implementation: toScore(r.control_implementation_pct),
        notes: r.control_notes || '',
      },
      residual: {
        likelihood: toScore(r.residual_likelihood),
        impact: toScore(r.residual_impact),
        ...residual,
      },
      risk_treatment: parseMitigationItems(r.mitigation_items)
        .map((item) => item && item.description)
        .filter(Boolean),
      after:
        r.after_score === null || r.after_score === undefined
          ? null
          : {
              likelihood: toScore(r.after_likelihood),
              impact: toScore(r.after_impact),
              ...after,
            },
    };
  });

  return { mode, level, total: data.length, data };
};

module.exports = { getDashboard, getEventDetails, SCORE_SUB, COUNTER_ORDER, COUNTER_META };
