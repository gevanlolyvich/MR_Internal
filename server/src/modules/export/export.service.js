const ExcelJS = require('exceljs');
const { query } = require('../../db/pool');
const repo = require('../risk-registers/riskRegister.repository');
const { getEventDetails } = require('../dashboard/dashboard.service');
const { getLevelByScore } = require('../../utils/riskLevel');
const { STATUS_LABEL, FOLLOW_UP_STATUS_LABEL } = require('../../config/status');
const ApiError = require('../../utils/ApiError');

const LEVEL_COLORS = {
  Rendah: 'FF22C55E',
  Moderat: 'FFEAB308',
  Tinggi: 'FFF97316',
  Ekstrem: 'FFDC2626',
};

const HEADER_BLUE = 'FF1D4ED8';

const COLUMNS = [
  { title: 'Risk Register', width: 16, key: 'risk_code' },
  { title: 'Objective', width: 30, key: 'objective' },
  { title: 'Risk Category', width: 20, key: 'category' },
  { title: 'Risk Event Code', width: 18, key: 'event_code' },
  { title: 'Risk Event', width: 30, key: 'event' },
  { title: 'Risk Cause', width: 30, key: 'cause' },
  { title: 'Risk Source', width: 14, key: 'source' },
  { title: 'Unit Kerja / Unit Usaha', width: 24, key: 'work_unit' },
  { title: 'Description', width: 26, key: 'severity_description' },
  { title: 'Rp', width: 16, key: 'rp' },
  { title: 'Inherent Likelihood', width: 12, key: 'inh_l' },
  { title: 'Inherent Impact', width: 12, key: 'inh_i' },
  { title: 'Inherent Risk Level', width: 16, key: 'inh_level' },
  { title: 'Existing Control', width: 14, key: 'control_present' },
  { title: 'Control Adequacy', width: 16, key: 'control_adequacy' },
  { title: 'Control Implementation', width: 16, key: 'control_pct' },
  { title: 'Keterangan Existing Control', width: 40, key: 'control_notes' },
  { title: 'Residual Likelihood', width: 12, key: 'res_l' },
  { title: 'Residual Impact', width: 12, key: 'res_i' },
  { title: 'Residual Risk Level', width: 16, key: 'res_level' },
  { title: 'Risk Treatment', width: 20, key: 'treatment' },
  { title: 'Instruksi MR', width: 40, key: 'instruction' },
  { title: 'Keterangan MR (Instruksi)', width: 32, key: 'instruction_note' },
  { title: 'Realisasi Officer', width: 40, key: 'realization' },
  { title: 'Bukti Dokumen', width: 34, key: 'documents' },
  { title: 'Status Penilaian', width: 26, key: 'follow_up_status' },
  { title: 'Keterangan MR (Akhir)', width: 32, key: 'mr_note' },
  { title: 'After Mitigation Likelihood', width: 14, key: 'aft_l' },
  { title: 'After Mitigation Impact', width: 14, key: 'aft_i' },
  { title: 'After Mitigation Level', width: 18, key: 'aft_level' },
  { title: 'Owner', width: 20, key: 'owner' },
  { title: 'Risk Officer', width: 20, key: 'officer' },
  { title: 'Branch', width: 24, key: 'branch' },
  { title: 'Status', width: 24, key: 'status' },
];

const buildWhere = (filters) => {
  const where = [];
  const params = [];
  if (filters.year) {
    where.push('rr.year = ?');
    params.push(Number(filters.year));
  }
  if (filters.branch) {
    where.push('rr.branch_id = ?');
    params.push(Number(filters.branch));
  }
  if (filters.status) {
    where.push('rr.status = ?');
    params.push(filters.status);
  }
  if (filters.owner) {
    where.push('rr.risk_owner_id = ?');
    params.push(Number(filters.owner));
  }
  if (filters.officer) {
    where.push('rr.risk_officer_id = ?');
    params.push(Number(filters.officer));
  }
  if (filters.category) {
    where.push('EXISTS (SELECT 1 FROM risk_register_categories c WHERE c.risk_register_id = rr.id AND c.category_id = ?)');
    params.push(Number(filters.category));
  }
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
};

const parseMitigation = (v) => {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
};

const textOrDash = (value) => (value === null || value === undefined || value === '' ? '-' : String(value));

const mitigationText = (item, pick) => {
  if (!item || typeof item === 'string') return '-';
  return textOrDash(pick(item));
};

const flattenRows = async (registers, levels) => {
  const rows = [];
  for (const reg of registers) {
    const nested = await repo.findNested(reg.id);
    const levelOf = (score) => {
      if (score === null || score === undefined) return '-';
      const f = levels.find((l) => Number(score) >= l.min_score && Number(score) <= l.max_score);
      return f ? f.level : '-';
    };

    for (const cat of nested) {
      for (const ev of cat.events || []) {
        const causes = ev.causes || [];
        const mitigations = parseMitigation(ev.mitigation_items);
        const total = Math.max(causes.length, mitigations.length, 1);
        const base = {
          risk_code: reg.risk_code,
          objective: reg.objective,
          category: cat.category_name,
          event_code: ev.event_code || '-',
          event: ev.name,
          inh_l: ev.inherent_likelihood,
          inh_i: ev.inherent_impact,
          inh_level: levelOf(ev.inherent_score),
          control_present: ev.control_present,
          control_adequacy: ev.control_adequacy,
          control_pct: ev.control_implementation_pct !== null && ev.control_implementation_pct !== undefined
            ? `${ev.control_implementation_pct}%`
            : null,
          control_notes: ev.control_notes || null,
          res_l: ev.residual_likelihood,
          res_i: ev.residual_impact,
          res_level: levelOf(ev.residual_score),
          aft_l: ev.after_likelihood,
          aft_i: ev.after_impact,
          aft_level: levelOf(ev.after_score),
          owner: reg.owner_name,
          officer: reg.officer_name,
          branch: reg.branch_name,
          status: STATUS_LABEL[reg.status] || reg.status,
        };

        for (let i = 0; i < total; i++) {
          const cause = causes[i] || null;
          const mit = mitigations[i] || null;
          const docs = mit && typeof mit !== 'string' && Array.isArray(mit.documents) && mit.documents.length
            ? mit.documents
            : [null];

          for (const doc of docs) {
            rows.push({
              ...base,
              cause: cause ? textOrDash(cause.name) : '-',
              source: cause ? textOrDash(cause.source_name) : '-',
              severity_description: cause ? textOrDash(cause.severity_description) : '-',
              rp: cause && cause.rp_amount !== null && cause.rp_amount !== undefined ? Number(cause.rp_amount) : null,
              work_unit: cause ? textOrDash(cause.work_unit) : '-',
              treatment: typeof mit === 'string' ? textOrDash(mit) : mitigationText(mit, (m) => m.description),
              instruction: mitigationText(mit, (m) => m.instruction?.text || m.follow_up),
              instruction_note: mitigationText(mit, (m) => m.instruction?.note),
              realization: mitigationText(mit, (m) => m.realization?.note),
              documents: doc ? textOrDash(typeof doc === 'string' ? doc : (doc.original_name || doc.name)) : '-',
              follow_up_status: mit && typeof mit !== 'string' && mit.follow_up_status
                ? textOrDash(FOLLOW_UP_STATUS_LABEL[mit.follow_up_status])
                : '-',
              mr_note: mitigationText(mit, (m) => m.mr_note),
            });
          }
        }
      }
    }
  }
  return rows;
};

const exportRiskRegister = async (filters) => {
  const { whereSql, params } = buildWhere(filters);
  const [registers] = await query(
    `SELECT rr.id, rr.risk_code, rr.objective, rr.status,
            b.name AS branch_name, ow.name AS owner_name, officer.name AS officer_name
       FROM risk_registers rr
       JOIN branches b ON b.id = rr.branch_id
       JOIN users ow ON ow.id = rr.risk_owner_id
       JOIN users officer ON officer.id = rr.risk_officer_id
       ${whereSql}
      ORDER BY rr.risk_code ASC`,
    params
  );

  const [levels] = await query('SELECT min_score, max_score, level FROM risk_level_master ORDER BY min_score ASC');
  const dataRows = await flattenRows(registers, levels);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'JXB Risk Management System';
  workbook.created = new Date();
  const ws = workbook.addWorksheet('Risk Register', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
  });
  ws.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));

  const lastCol = COLUMNS.length;
  const headerRow = ws.getRow(1);
  COLUMNS.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.title;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_BLUE } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };
  });
  headerRow.height = 34;

  const eventIdentity = (r) => `${r.risk_code}||${r.category}||${r.event_code}`;
  const causeIdentity = (r) => [
    eventIdentity(r),
    r.cause,
    r.source,
    r.severity_description,
    r.rp,
    r.work_unit,
  ].join('||');
  const mitigationIdentity = (r) => [
    eventIdentity(r),
    r.cause,
    r.treatment,
    r.instruction,
    r.instruction_note,
    r.realization,
    r.follow_up_status,
    r.mr_note,
  ].join('||');

  const identityOf = {
    risk_code: (r) => r.risk_code,
    objective: (r) => r.risk_code,
    category: (r) => `${r.risk_code}||${r.category}`,
    event_code: eventIdentity,
    event: eventIdentity,
    inh_l: eventIdentity,
    inh_i: eventIdentity,
    inh_level: eventIdentity,
    control_present: eventIdentity,
    control_adequacy: eventIdentity,
    control_pct: eventIdentity,
    control_notes: eventIdentity,
    res_l: eventIdentity,
    res_i: eventIdentity,
    res_level: eventIdentity,
    aft_l: eventIdentity,
    aft_i: eventIdentity,
    aft_level: eventIdentity,
    cause: causeIdentity,
    source: causeIdentity,
    severity_description: causeIdentity,
    rp: causeIdentity,
    work_unit: causeIdentity,
    treatment: mitigationIdentity,
    instruction: mitigationIdentity,
    instruction_note: mitigationIdentity,
    realization: mitigationIdentity,
    follow_up_status: mitigationIdentity,
    mr_note: mitigationIdentity,
    owner: (r) => r.risk_code,
    officer: (r) => r.risk_code,
    branch: (r) => r.risk_code,
    status: (r) => r.risk_code,
  };

  const border = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };

  dataRows.forEach((row, idx) => {
    const r = ws.getRow(idx + 2);
    let maxLines = 1;

    COLUMNS.forEach((c, i) => {
      const cell = r.getCell(i + 1);
      const value = row[c.key];
      const prev = dataRows[idx - 1];
      const repeated = prev && identityOf[c.key] && identityOf[c.key](row) === identityOf[c.key](prev);

      if (c.key === 'rp' && value !== null && value !== undefined) {
        cell.numFmt = '#,##0';
      } else if (['inh_l', 'inh_i', 'res_l', 'res_i', 'aft_l', 'aft_i'].includes(c.key)) {
        cell.numFmt = '0';
      }

      const text = repeated ? '' : (value === null || value === undefined ? '' : value);
      cell.value = text;
      cell.font = { size: 10 };
      cell.border = border;
      cell.alignment = {
        horizontal: ['inh_l', 'inh_i', 'res_l', 'res_i', 'aft_l', 'aft_i', 'rp', 'control_pct', 'inh_level', 'res_level', 'aft_level', 'follow_up_status', 'status'].includes(c.key)
          ? 'center'
          : 'left',
        vertical: 'middle',
        wrapText: ['objective', 'event', 'cause', 'source', 'severity_description', 'work_unit', 'control_present', 'control_adequacy', 'control_notes', 'treatment', 'instruction', 'instruction_note', 'realization', 'documents', 'mr_note'].includes(c.key),
      };

      if (typeof text === 'string' && cell.alignment.wrapText) {
        const charsPerLine = Math.max(12, (c.width || 15) - 2);
        const lines = text.split('\n').reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);
        maxLines = Math.max(maxLines, lines);
      }
    });

    r.height = Math.min(96, Math.max(24, maxLines * 14 + 6));

    ['inh_level', 'res_level', 'aft_level'].forEach((key) => {
      const col = COLUMNS.findIndex((c) => c.key === key) + 1;
      const cell = r.getCell(col);
      const color = LEVEL_COLORS[r.getCell(col).value];
      if (color) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
        cell.font = { size: 10, bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  Object.entries(identityOf).forEach(([key, idOf]) => {
    const col = COLUMNS.findIndex((c) => c.key === key) + 1;
    let runStart = 2;
    for (let i = 1; i <= dataRows.length; i++) {
      const cur = dataRows[i];
      const prev = dataRows[i - 1];
      const same = i < dataRows.length && cur && prev && idOf(cur) === idOf(prev);
      if (!same) {
        const runLen = i - (runStart - 2);
        if (runLen > 1) {
          ws.mergeCells(runStart, col, i + 1, col);
          const cell = ws.getCell(runStart, col);
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        }
        runStart = i + 2;
      }
    }
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: dataRows.length ? dataRows.length + 1 : 1, column: lastCol },
  };

  if (!dataRows.length) {
    ws.getRow(2).getCell(1).value = 'Tidak ada data untuk filter yang dipilih';
    ws.getRow(2).getCell(1).font = { italic: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return buffer;
};

const DETAIL_COLUMNS = {
  inherent: [
    { title: 'Risk Category', width: 20, key: 'category' },
    { title: 'Kode Risk Event', width: 18, key: 'event_code' },
    { title: 'Risk Event', width: 30, key: 'event' },
    { title: 'Risk Cause', width: 34, key: 'cause' },
    { title: 'Inherent Likelihood', width: 12, key: 'inh_l' },
    { title: 'Inherent Impact', width: 12, key: 'inh_i' },
    { title: 'Inherent Score', width: 12, key: 'inh_score' },
    { title: 'Inherent Risk Level', width: 16, key: 'inh_level' },
    { title: 'Existing Control', width: 14, key: 'control_present' },
    { title: 'Control Adequacy', width: 18, key: 'control_adequacy' },
    { title: 'Control Implementation', width: 16, key: 'control_pct' },
    { title: 'Keterangan Existing Control', width: 40, key: 'control_notes' },
    { title: 'Residual Likelihood', width: 12, key: 'res_l' },
    { title: 'Residual Impact', width: 12, key: 'res_i' },
    { title: 'Residual Score', width: 12, key: 'res_score' },
    { title: 'Residual Risk Level', width: 16, key: 'res_level' },
    { title: 'Risk Register', width: 16, key: 'risk_code' },
  ],
  after: [
    { title: 'Risk Category', width: 20, key: 'category' },
    { title: 'Kode Risk Event', width: 18, key: 'event_code' },
    { title: 'Risk Event', width: 30, key: 'event' },
    { title: 'Risk Cause', width: 34, key: 'cause' },
    { title: 'Risk Treatment', width: 40, key: 'treatment' },
    { title: 'After Mitigation Likelihood', width: 14, key: 'aft_l' },
    { title: 'After Mitigation Impact', width: 14, key: 'aft_i' },
    { title: 'After Mitigation Score', width: 14, key: 'aft_score' },
    { title: 'After Mitigation Level', width: 18, key: 'aft_level' },
    { title: 'Risk Register', width: 16, key: 'risk_code' },
  ],
  status: [
    { title: 'Risk Category', width: 20, key: 'category' },
    { title: 'Kode Risk Event', width: 18, key: 'event_code' },
    { title: 'Risk Event', width: 30, key: 'event' },
    { title: 'Inherent Likelihood', width: 12, key: 'inh_l' },
    { title: 'Inherent Impact', width: 12, key: 'inh_i' },
    { title: 'Inherent Score', width: 12, key: 'inh_score' },
    { title: 'Inherent Risk Level', width: 16, key: 'inh_level' },
    { title: 'Existing Control', width: 14, key: 'control_present' },
    { title: 'Control Adequacy', width: 18, key: 'control_adequacy' },
    { title: 'Control Implementation', width: 16, key: 'control_pct' },
    { title: 'Keterangan Existing Control', width: 40, key: 'control_notes' },
    { title: 'Residual Likelihood', width: 12, key: 'res_l' },
    { title: 'Residual Impact', width: 12, key: 'res_i' },
    { title: 'Residual Score', width: 12, key: 'res_score' },
    { title: 'Residual Risk Level', width: 16, key: 'res_level' },
    { title: 'Risk Treatment', width: 40, key: 'treatment' },
    { title: 'After Mitigation Likelihood', width: 14, key: 'aft_l' },
    { title: 'After Mitigation Impact', width: 14, key: 'aft_i' },
    { title: 'After Mitigation Score', width: 14, key: 'aft_score' },
    { title: 'After Mitigation Level', width: 18, key: 'aft_level' },
    { title: 'Instruksi Tindak Lanjut', width: 34, key: 'instruction' },
    { title: 'Realisasi Tindak Lanjut', width: 34, key: 'realization' },
    { title: 'Catatan MR', width: 30, key: 'mr_note' },
    { title: 'Status', width: 22, key: 'status_label' },
    { title: 'Risk Register', width: 16, key: 'risk_code' },
  ],
};

const controlPresentLabel = (value) => {
  if (value === 'ADA') return 'Ada';
  if (value === 'TIDAK_ADA') return 'Tidak Ada';
  return '-';
};

const controlAdequacyLabel = (value) => {
  if (value === 'MEMADAI') return 'Memadai';
  if (value === 'BELUM_MEMADAI') return 'Belum Memadai';
  return '-';
};

/**
 * Export Excel untuk tabel drill-down Dashboard (inherent / after / status tindak lanjut).
 * @param {object} user - req.user (untuk scope)
 * @param {{mode:'inherent'|'after'|'status', level?:string, status?:string}} filters
 */
const exportEventDetails = async (user, { mode, level, status }) => {
  const isStatus = mode === 'status';
  const result = await getEventDetails(user, { mode, level, status });
  const isInherent = mode === 'inherent';
  const columns = DETAIL_COLUMNS[mode];
  const sheetName = isStatus
    ? `Detail ${result.status || status || 'Status'}`.slice(0, 31)
    : isInherent
      ? 'Detail Inherent Risk'
      : 'Detail After Mitigation';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'JXB Risk Management System';
  workbook.created = new Date();
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
  });
  ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

  const lastCol = columns.length;
  const headerRow = ws.getRow(1);
  columns.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.title;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_BLUE } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };
  });
  headerRow.height = 34;

  const border = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };
  const centerKeys = [
    'inh_l', 'inh_i', 'inh_score', 'inh_level',
    'control_present', 'control_adequacy', 'control_pct',
    'res_l', 'res_i', 'res_score', 'res_level',
    'aft_l', 'aft_i', 'aft_score', 'aft_level',
    'status_label',
  ];
  const wrapKeys = ['category', 'event', 'cause', 'control_notes', 'treatment', 'instruction', 'realization', 'mr_note', 'status_label'];

  result.data.forEach((item, idx) => {
    const values = isStatus
      ? {
          category: item.category_name,
          event_code: item.event_code,
          event: item.event_name,
          inh_l: item.inherent.likelihood,
          inh_i: item.inherent.impact,
          inh_score: item.inherent.score,
          inh_level: item.inherent.level,
          control_present: controlPresentLabel(item.control?.present),
          control_adequacy: controlAdequacyLabel(item.control?.adequacy),
          control_pct:
            item.control?.implementation === null || item.control?.implementation === undefined
              ? '-'
              : `${item.control.implementation}%`,
          control_notes: item.control?.notes || '-',
          res_l: item.residual.likelihood,
          res_i: item.residual.impact,
          res_score: item.residual.score,
          res_level: item.residual.level,
          treatment: item.risk_treatment || '-',
          aft_l: item.after?.likelihood ?? null,
          aft_i: item.after?.impact ?? null,
          aft_score: item.after?.score ?? null,
          aft_level: item.after?.level ?? '-',
          instruction: item.instruction || '-',
          realization: item.realization || '-',
          mr_note: item.mr_note || '-',
          status_label: item.status_label || '-',
          risk_code: item.risk_code,
        }
      : isInherent
      ? {
          category: item.category_name,
          event_code: item.event_code,
          event: item.event_name,
          cause: item.causes.join('\n') || '-',
          inh_l: item.inherent.likelihood,
          inh_i: item.inherent.impact,
          inh_score: item.inherent.score,
          inh_level: item.inherent.level,
          control_present: controlPresentLabel(item.control.present),
          control_adequacy: controlAdequacyLabel(item.control.adequacy),
          control_pct:
            item.control.implementation === null || item.control.implementation === undefined
              ? '-'
              : `${item.control.implementation}%`,
          control_notes: item.control.notes || '-',
          res_l: item.residual.likelihood,
          res_i: item.residual.impact,
          res_score: item.residual.score,
          res_level: item.residual.level,
          risk_code: item.risk_code,
        }
      : {
          category: item.category_name,
          event_code: item.event_code,
          event: item.event_name,
          cause: item.causes.join('\n') || '-',
          treatment: item.risk_treatment.join('\n') || '-',
          aft_l: item.after?.likelihood ?? null,
          aft_i: item.after?.impact ?? null,
          aft_score: item.after?.score ?? null,
          aft_level: item.after?.level ?? '-',
          risk_code: item.risk_code,
        };

    const row = ws.getRow(idx + 2);
    let maxLines = 1;

    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const value = values[c.key];
      if (['inh_score', 'res_score', 'aft_score'].includes(c.key) && value !== null && value !== undefined) {
        cell.numFmt = '0';
      }
      cell.value = value === null || value === undefined || value === '' ? '-' : value;
      cell.font = { size: 10 };
      cell.border = border;
      cell.alignment = {
        horizontal: centerKeys.includes(c.key) ? 'center' : 'left',
        vertical: 'middle',
        wrapText: wrapKeys.includes(c.key),
      };

      if (typeof cell.value === 'string' && cell.alignment.wrapText) {
        const charsPerLine = Math.max(12, (c.width || 15) - 2);
        const lines = cell.value
          .split('\n')
          .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);
        maxLines = Math.max(maxLines, lines);
      }
    });

    row.height = Math.min(120, Math.max(24, maxLines * 14 + 6));

    (isStatus ? ['inh_level', 'res_level', 'aft_level'] : isInherent ? ['inh_level', 'res_level'] : ['aft_level']).forEach((key) => {
      const col = columns.findIndex((c) => c.key === key) + 1;
      const cell = row.getCell(col);
      const color = LEVEL_COLORS[cell.value];
      if (color) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
        cell.font = { size: 10, bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: result.data.length ? result.data.length + 1 : 1, column: lastCol },
  };

  if (!result.data.length) {
    ws.getRow(2).getCell(1).value = isStatus ? 'Tidak ada data untuk status yang dipilih' : 'Tidak ada data untuk level yang dipilih';
    ws.getRow(2).getCell(1).font = { italic: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return { buffer, mode, level, status, total: result.total };
};

module.exports = { exportRiskRegister, exportEventDetails, flattenRows };
