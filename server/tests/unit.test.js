/**
 * Test tanpa database: permission matrix, status, util.
 * Jalankan: npm run test:unit
 */
process.env.NODE_ENV = 'test';

const { PERMISSIONS, ROLES, hasPermission } = require('../src/config/roles');
const {
  STATUS,
  EDITABLE_STATUS,
  OWNER_PENDING,
  MR_PENDING,
  ALL_STATUS,
  FOLLOW_UP_DONE,
  FOLLOW_UP_RETURN,
} = require('../src/config/status');
const { calcScore } = require('../src/utils/riskLevel');
const { parsePagination } = require('../src/utils/pagination');
const ApiError = require('../src/utils/ApiError');
const repo = require('../src/modules/risk-registers/riskRegister.repository');
const { flattenRows } = require('../src/modules/export/export.service');

describe('Permission matrix', () => {
  test('Risk Officer TIDAK boleh approve', () => {
    expect(hasPermission(ROLES.RISK_OFFICER, 'approval:owner')).toBe(false);
    expect(hasPermission(ROLES.RISK_OFFICER, 'approval:mr')).toBe(false);
  });

  test('Risk Owner TIDAK boleh edit/create risk register', () => {
    expect(hasPermission(ROLES.RISK_OWNER, 'risk-register:edit')).toBe(false);
    expect(hasPermission(ROLES.RISK_OWNER, 'risk-register:create')).toBe(false);
    expect(hasPermission(ROLES.RISK_OWNER, 'risk-register:submit')).toBe(false);
    expect(hasPermission(ROLES.RISK_OWNER, 'risk-register:view')).toBe(true);
    expect(hasPermission(ROLES.RISK_OWNER, 'approval:owner')).toBe(true);
  });

  test('MR memiliki akses penuh (dashboard, master, user, branch, matrix, monitoring, export, audit)', () => {
    [
      'dashboard:view',
      'risk-register:view',
      'approval:mr',
      'user:manage',
      'branch:manage',
      'master:manage',
      'matrix:view',
      'monitoring:view',
      'export:run',
      'audit:view',
    ].forEach((p) => expect(hasPermission(ROLES.MR, p)).toBe(true));
  });

  test('MR TIDAK membuat/mengedit risk register (read-only untuk data officer)', () => {
    expect(hasPermission(ROLES.MR, 'risk-register:create')).toBe(false);
    expect(hasPermission(ROLES.MR, 'risk-register:edit')).toBe(false);
    expect(hasPermission(ROLES.MR, 'risk-register:submit')).toBe(false);
  });

  test('Risk Officer dapat create/edit/submit', () => {
    expect(hasPermission(ROLES.RISK_OFFICER, 'risk-register:create')).toBe(true);
    expect(hasPermission(ROLES.RISK_OFFICER, 'risk-register:edit')).toBe(true);
    expect(hasPermission(ROLES.RISK_OFFICER, 'risk-register:submit')).toBe(true);
  });

  test('Role tidak dikenal tidak punya permission', () => {
    expect(hasPermission('HACKER', 'dashboard:view')).toBe(false);
  });

  test('Setiap role punya permission list', () => {
    Object.values(ROLES).forEach((r) => expect(PERMISSIONS[r].length).toBeGreaterThan(0));
  });
});

describe('Status system (terpusat)', () => {
  test('Status sesuai spesifikasi workflow', () => {
    expect(Object.keys(STATUS)).toEqual(
      expect.arrayContaining([
        'DRAFT',
        'WAITING_OWNER_APPROVAL',
        'REJECTED_BY_OWNER',
        'WAITING_MR_APPROVAL',
        'REJECTED_BY_MR',
        'APPROVED',
        'ARCHIVED',
        'WAITING_MR_INSTRUCTION',
        'WAITING_OFFICER_FOLLOWUP',
      ])
    );
  });

  test('Hanya DRAFT dan REJECTED_* yang dapat diedit Risk Officer', () => {
    expect(EDITABLE_STATUS).toEqual([STATUS.DRAFT, STATUS.REJECTED_BY_OWNER, STATUS.REJECTED_BY_MR]);
  });

  test('Antrian approval owner & MR berbeda', () => {
    expect(OWNER_PENDING).toEqual([STATUS.WAITING_OWNER_APPROVAL]);
    expect(MR_PENDING).toEqual([STATUS.WAITING_MR_INSTRUCTION, STATUS.WAITING_MR_APPROVAL]);
    expect(ALL_STATUS.length).toBe(9);
  });

  test('Penilaian MR: status item Sesuai / Belum Sesuai / Belum Ditindaklanjuti', () => {
    expect(FOLLOW_UP_DONE).toBe('SELESAI');
    expect(FOLLOW_UP_RETURN).toEqual(['BELUM_MEMADAI', 'TIDAK_DAPAT_DITINDAKLANJUTI']);
  });
});

describe('Risk calculation (Score = Likelihood x Impact)', () => {
  test('1 x 1 = 1', () => expect(calcScore(1, 1)).toBe(1));
  test('3 x 3 = 9', () => expect(calcScore(3, 3)).toBe(9));
  test('5 x 5 = 25', () => expect(calcScore(5, 5)).toBe(25));
  test('string angka dari input form tetap dihitung', () => expect(calcScore('4', '3')).toBe(12));
});

describe('Pagination', () => {
  test('default dan batas', () => {
    expect(parsePagination({}, 15, 100)).toEqual({ page: 1, limit: 15, offset: 0 });
    expect(parsePagination({ page: '3', limit: '10' }, 15, 100)).toEqual({ page: 3, limit: 10, offset: 20 });
    expect(parsePagination({ limit: '9999' }, 15, 100).limit).toBe(100);
    expect(parsePagination({ page: '-5' }, 15, 100).page).toBe(1);
  });
});

describe('ApiError', () => {
  test('helper status code', () => {
    expect(ApiError.badRequest().statusCode).toBe(400);
    expect(ApiError.unauthorized().statusCode).toBe(401);
    expect(ApiError.forbidden().statusCode).toBe(403);
    expect(ApiError.notFound().statusCode).toBe(404);
    expect(ApiError.conflict().statusCode).toBe(409);
  });
});

describe('Excel export Risk Register', () => {
  test('memasangkan cause dan mitigation per index serta memecah dokumen ke baris berbeda', async () => {
    const spy = jest.spyOn(repo, 'findNested').mockResolvedValue([
      {
        category_name: 'Keuangan',
        events: [
          {
            event_code: 'R-26-C1C-001',
            name: 'Risk Event 1',
            inherent_likelihood: 3,
            inherent_impact: 3,
            inherent_score: 9,
            control_present: 'Ada',
            control_adequacy: 'Cukup',
            control_implementation_pct: 80,
            residual_likelihood: 2,
            residual_impact: 2,
            residual_score: 4,
            after_likelihood: 1,
            after_impact: 1,
            after_score: 1,
            causes: [
              { name: 'Cause 1', source_name: 'Internal', severity_description: 'Dampak 1', rp_amount: 1000, work_unit: 'Unit A' },
              { name: 'Cause 2', source_name: 'Eksternal', severity_description: 'Dampak 2', rp_amount: 2000, work_unit: 'Unit B' },
            ],
            mitigation_items: JSON.stringify([
              {
                id: 'm1',
                description: 'Mitigasi 1',
                instruction: { text: 'Instruksi 1', note: 'Catatan MR 1' },
                realization: { note: 'Realisasi 1' },
                documents: [{ original_name: 'bukti-1.pdf' }, { original_name: 'bukti-2.pdf' }],
                follow_up_status: 'SELESAI',
                mr_note: 'MR akhir 1',
              },
              {
                id: 'm2',
                description: 'Mitigasi 2',
                instruction: { text: 'Instruksi 2', note: 'Catatan MR 2' },
                realization: { note: 'Realisasi 2' },
                documents: [{ original_name: 'bukti-3.pdf' }, { original_name: 'bukti-4.pdf' }],
                follow_up_status: 'BELUM_MEMADAI',
                mr_note: 'MR akhir 2',
              },
            ]),
          },
        ],
      },
    ]);

    const levels = [
      { min_score: 1, max_score: 4, level: 'Rendah' },
      { min_score: 5, max_score: 9, level: 'Moderat' },
      { min_score: 10, max_score: 16, level: 'Tinggi' },
      { min_score: 17, max_score: 25, level: 'Ekstrem' },
    ];
    const rows = await flattenRows(
      [{ id: 1, risk_code: 'RISK-2026-0001', objective: 'Objective', status: 'APPROVED', owner_name: 'Owner', officer_name: 'Officer', branch_name: 'Branch' }],
      levels
    );

    expect(rows).toHaveLength(4);
    expect(rows[0].cause).toBe('Cause 1');
    expect(rows[0].source).toBe('Internal');
    expect(rows[0].treatment).toBe('Mitigasi 1');
    expect(rows[0].documents).toBe('bukti-1.pdf');
    expect(rows[1].documents).toBe('bukti-2.pdf');
    expect(rows[2].cause).toBe('Cause 2');
    expect(rows[2].treatment).toBe('Mitigasi 2');
    expect(rows[2].documents).toBe('bukti-3.pdf');
    expect(rows[3].documents).toBe('bukti-4.pdf');
    expect(rows.some((r) => r.cause.includes(',') || r.cause.includes('|'))).toBe(false);
    expect(rows.some((r) => r.documents.includes(',' ) || r.documents.includes('|'))).toBe(false);
    expect(rows.some((r) => r.treatment.includes('|'))).toBe(false);

    spy.mockRestore();
  });
});
